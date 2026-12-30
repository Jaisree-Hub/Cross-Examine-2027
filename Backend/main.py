import random
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from database import init_db
from extractor import extract_bundle_pages
from library_routes import router as library_router
from llm_client import analyze_bundle_with_gemini, generate_executive_brief
from verifier import (
    audit_statutory,
    build_chronology_and_contradictions,
    extract_dates,
    extract_pii,
)

app = FastAPI(title="Cross-Examine Hackathon 2027 Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(library_router)


@app.on_event("startup")
def on_startup() -> None:
    init_db()


@app.get("/health")
def health() -> dict:
    return {"ok": True, "engine": "python-fastapi", "port": 4000}


def _normalize_contradictions(
    raw_items: Any,
    fallback_items: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    if not isinstance(raw_items, list) or not raw_items:
        return fallback_items

    normalized: List[Dict[str, Any]] = []
    for idx, item in enumerate(raw_items, start=1):
        if isinstance(item, dict):
            citations = item.get("citations")
            if not isinstance(citations, list):
                citations = []
            normalized.append(
                {
                    "id": str(item.get("id") or f"llm-c-{idx}"),
                    "title": str(item.get("title") or "Cross-Document Discrepancy"),
                    "severity": str(item.get("severity") or "medium"),
                    "detail": str(item.get("detail") or ""),
                    "citations": [str(c) for c in citations],
                    "status": str(item.get("status") or "Needs Manual Verification"),
                }
            )
        elif isinstance(item, str) and item.strip():
            normalized.append(
                {
                    "id": f"llm-c-{idx}",
                    "title": "Cross-Document Discrepancy",
                    "severity": "medium",
                    "detail": item.strip(),
                    "citations": [],
                    "status": "Needs Manual Verification",
                }
            )

    return normalized or fallback_items


def _normalize_statutory(
    raw_items: Any,
    fallback_statutory: Dict[str, Any],
) -> Dict[str, Any]:
    merged = dict(fallback_statutory) if isinstance(fallback_statutory, dict) else {}
    if isinstance(raw_items, list) and raw_items:
        merged["llmChecks"] = raw_items
    elif isinstance(raw_items, dict):
        merged.update(raw_items)
    return merged


@app.post("/api/analyze")
async def analyze_bundle(
    files: List[UploadFile] = File(...),
    piiShieldEnabled: str = Form("true"),
) -> dict:
    if not files:
        raise HTTPException(status_code=400, detail="No case files uploaded.")

    shield_enabled = piiShieldEnabled.lower() != "false"
    pages: List[Dict[str, Any]] = []
    combined_parts: List[str] = []

    for f in files:
        raw_bytes = await f.read()
        extracted = extract_bundle_pages(
            filename=f.filename or "bundle.pdf",
            content_type=f.content_type or "",
            data=raw_bytes,
        )
        pages.extend(extracted)
        combined_parts.extend(str(p.get("excerpt") or p.get("text") or "") for p in extracted)

    combined_text = "\n".join(combined_parts)
    dates = extract_dates(combined_text)
    statutory = audit_statutory(combined_text, dates)
    chrono_pack = build_chronology_and_contradictions(pages)
    pii_pack = extract_pii(pages, shield_enabled=shield_enabled)
    scripts = sorted({str(p.get("script") or "Unknown") for p in pages})

    local_chronology = chrono_pack.get("events") or []
    local_contradictions = chrono_pack.get("contradictions") or []

    llm_analysis = analyze_bundle_with_gemini(
        pages=pages,
        local_chronology=local_chronology,
        local_contradictions=local_contradictions,
        local_statutory=statutory.get("checks", []) if isinstance(statutory, dict) else [],
        file_count=len(files),
    )

    contradictions = _normalize_contradictions(
        llm_analysis.get("contradictions"),
        local_contradictions,
    )
    statutory_merged = _normalize_statutory(
        llm_analysis.get("statutory"),
        statutory,
    )

    exec_summary = str(llm_analysis.get("executive_summary") or "").strip()
    if not exec_summary:
        exec_summary = generate_executive_brief(
            pages=pages,
            chronology=local_chronology,
            contradictions=contradictions,
            statutory=statutory_merged.get("checks", []),
            file_count=len(files),
            page_count=len(pages),
            scripts=scripts,
            contradiction_count=len(contradictions),
            pii_total=pii_pack.get("total", 0),
            shield_enabled=shield_enabled,
        )

    highlights = [
        f"Source engine: {llm_analysis.get('source', 'local-fallback')}"
        + (f" ({llm_analysis['model']})" if llm_analysis.get("model") else ""),
        f"Chronology events indexed: {len(local_chronology)}",
        f"Contradictions flagged: {len(contradictions)}",
        f"PII entities shielded: {pii_pack.get('total', 0)}" if shield_enabled else "PII Shield disabled",
    ]

    offense_date = (
        statutory_merged.get("offenseDate")
        if isinstance(statutory_merged, dict)
        else None
    ) or "Undated"
    cutoff_status = (
        statutory_merged.get("status")
        if isinstance(statutory_merged, dict)
        else "Ready"
    ) or "Ready"

    return {
        "id": str(uuid.uuid4()),
        "caseNumber": f"CASE-{datetime.now().year}-{random.randint(1000, 9999)}",
        "title": " + ".join(f.filename or "file" for f in files)[:90],
        "court": "Chamber Bundle Review",
        "crimeNumber": "Pending FIR Verification",
        "posture": "Contradictions Flagged" if contradictions else "Analyzed",
        "offenseDate": offense_date,
        "bundleMeta": f"{len(files)} file(s) · {len(pages)} page(s)",
        "pagesAnalyzed": len(pages),
        "cutoffStatus": cutoff_status,
        "execSummary": exec_summary,
        "highlights": highlights,
        "entities": {
            "Files & Scripts": [
                f"{p.get('docName', 'doc')} (p.{p.get('page', 1)} · {p.get('script', 'Unknown')})"
                for p in pages[:8]
            ],
            "Dates Found": dates or ["None detected"],
        },
        "contradictions": contradictions,
        "chronology": local_chronology,
        "statutory": statutory_merged,
        "pii": pii_pack,
        "pages": pages,
        "analyzedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }


FRONTEND_DIR = Path(__file__).resolve().parent.parent / "Frontend"


@app.get("/")
def serve_home() -> FileResponse:
    return FileResponse(FRONTEND_DIR / "uiux.html")


if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")