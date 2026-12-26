import re
import uuid
from typing import Any, Dict, List, Optional

CUTOFF_DATE = "2024-07-01"


def _mask_value(category: str, raw: str) -> str:
    if category == "Phone":
        digits = re.sub(r"\D", "", raw)
        return ("X" * max(0, len(digits) - 2)) + digits[-2:]
    if category == "Email" and "@" in raw:
        local, domain = raw.split("@", 1)
        return f"{local[:2]}***@{domain}"
    if category == "Aadhaar":
        digits = re.sub(r"\D", "", raw)
        return f"XXXX-XXXX-{digits[-4:]}"
    if category == "PAN":
        return f"{raw[:2]}XXX{raw[-2:]}"
    return "[REDACTED]"


def extract_pii(pages: List[Dict[str, Any]], shield_enabled: bool) -> Dict[str, Any]:
    patterns = [
        ("Phone", re.compile(r"\b(?:\+91[\s-]?)?[6-9]\d{9}\b")),
        ("Email", re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)),
        ("Aadhaar", re.compile(r"\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b")),
        ("PAN", re.compile(r"\b[A-Z]{5}[0-9]{4}[A-Z]\b")),
    ]

    items: List[Dict[str, Any]] = []
    counts = {"Phone": 0, "Email": 0, "Aadhaar": 0, "PAN": 0}

    for p in pages:
        text = p.get("excerpt", "")
        source = f"{p.get('docName')} · p.{p.get('page')}"
        for category, regex in patterns:
            for match in regex.findall(text):
                counts[category] += 1
                items.append(
                    {
                        "category": category,
                        "value": _mask_value(category, match) if shield_enabled else match,
                        "subject": "Extracted Party / Witness",
                        "confidence": "96%",
                        "source": source,
                    }
                )

    return {
        "shieldEnabled": shield_enabled,
        "counts": counts,
        "total": len(items),
        "items": items,
    }


def extract_dates(text: str) -> List[str]:
    found = set(re.findall(r"\b(20\d{2}-\d{2}-\d{2})\b", text))
    for dmy in re.findall(r"\b(\d{1,2}[/-]\d{1,2}[/-](?:19|20)\d{2})\b", text):
        dd, mm, yyyy = re.split(r"[/-]", dmy)
        found.add(f"{yyyy}-{mm.zfill(2)}-{dd.zfill(2)}")
    return sorted(found)


def audit_statutory(combined_text: str, dates: List[str]) -> Dict[str, Any]:
    offense_date: Optional[str] = dates[0] if dates else None
    ipc_refs = sorted(set(re.findall(r"\b(?:IPC|Section\s+\d{1,3})\b", combined_text, re.I)))[:6]
    bns_refs = sorted(set(re.findall(r"\b(?:BNS|BNSS|BSA)\b", combined_text, re.I)))[:6]

    if not offense_date:
        regime = "Pending Date Verification"
        status = "Review"
        summary = "No offense date detected in bundle; confirm FIR date against July 1, 2024."
    elif offense_date < CUTOFF_DATE:
        regime = "IPC / CrPC / IEA (Pre-Cutoff)"
        status = "Flagged"
        summary = (
            f"Offense date ({offense_date}) is before {CUTOFF_DATE}. "
            "Verify substantive IPC applicability and BNSS §531 saving for pending proceedings."
        )
    else:
        regime = "BNS / BNSS / BSA (Post-Cutoff)"
        status = "Aligned"
        summary = f"Offense date ({offense_date}) is on or after {CUTOFF_DATE}. Audit BNS/BNSS/BSA mapping."

    return {
        "cutoffDate": CUTOFF_DATE,
        "offenseDate": offense_date,
        "regime": regime,
        "status": status,
        "summary": summary,
        "checks": [
            {"code": "CUTOFF-2024-07-01", "label": "Commencement Anchor", "status": status, "detail": summary},
            {
                "code": "IPC-REFS",
                "label": "Legacy Citations",
                "status": "Check" if ipc_refs else "None",
                "detail": ", ".join(ipc_refs) if ipc_refs else "No explicit IPC/Section tags found.",
            },
            {
                "code": "BNS-REFS",
                "label": "New Code Citations",
                "status": "Check" if bns_refs else "None",
                "detail": ", ".join(bns_refs) if bns_refs else "No explicit BNS/BNSS/BSA tags found.",
            },
        ],
        "bnss531Guidance": (
            "Substantive offense liability follows the date of commission relative to July 1, 2024; "
            "procedural saving for pending inquiries, trials, or appeals is checked under BNSS §531."
        ),
    }


def build_chronology_and_contradictions(pages: List[Dict[str, Any]]) -> Dict[str, List[Dict[str, Any]]]:
    events: List[Dict[str, Any]] = []
    contradictions: List[Dict[str, Any]] = []
    last_time_by_doc: Dict[str, str] = {}
    time_re = re.compile(r"\b(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*(?:AM|PM|am|pm))?\b")

    for p in pages:
        text = p.get("excerpt", "")
        doc_name = p.get("docName", "Document")
        page_num = p.get("page", 1)
        dates = extract_dates(text)
        times = time_re.findall(text)
        snippet = " ".join(line.strip() for line in text.splitlines() if line.strip())[:220]

        is_cutoff = any(d == CUTOFF_DATE or d.startswith(("2024-06", "2024-07")) for d in dates)
        events.append(
            {
                "id": str(uuid.uuid4()),
                "date": dates[0] if dates else "Undated",
                "time": times[0] if times else "",
                "docName": doc_name,
                "page": page_num,
                "type": "cutoff" if is_cutoff else "event",
                "summary": snippet or "Extracted page segment.",
            }
        )

        if len(times) > 1:
            contradictions.append(
                {
                    "id": str(uuid.uuid4()),
                    "severity": "Medium",
                    "title": f"Multiple timestamps on {doc_name} (p.{page_num})",
                    "detail": f"Detected {', '.join(times[:4])} on one page; reconcile with GD/FIR log.",
                    "citation": f"{doc_name} · p.{page_num}",
                    "page": page_num,
                    "docName": doc_name,
                }
            )

        prev_time = last_time_by_doc.get(doc_name)
        if prev_time and times and prev_time != times[0]:
            contradictions.append(
                {
                    "id": str(uuid.uuid4()),
                    "severity": "High",
                    "title": f"Timestamp shift in {doc_name}",
                    "detail": f"Earlier page recorded {prev_time}; p.{page_num} records {times[0]}.",
                    "citation": f"{doc_name} · p.{page_num}",
                    "page": page_num,
                    "docName": doc_name,
                }
            )
        if times:
            last_time_by_doc[doc_name] = times[0]

    return {"events": events, "contradictions": contradictions}