import json
import os
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()


def _extract_json_object(raw_text: str) -> Dict[str, Any]:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        lines = [line for line in lines if not line.strip().startswith("```")]
        cleaned = "\n".join(lines).strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        cleaned = cleaned[start : end + 1]
    parsed = json.loads(cleaned)
    return parsed if isinstance(parsed, dict) else {}


def _build_local_fallback(
    pages: List[Dict[str, Any]],
    local_chronology: List[Dict[str, Any]],
    local_contradictions: List[Dict[str, Any]],
    local_statutory: List[Dict[str, Any]],
    reason: str,
    model: Optional[str] = None,
    error: Optional[str] = None,
    file_count: Optional[int] = None,
) -> Dict[str, Any]:
    doc_names = sorted({str(p.get("docName") or "document") for p in pages})
    doc_label = ", ".join(doc_names[:4]) if doc_names else "uploaded bundle"
    count_label = f"{file_count} file(s), " if file_count is not None else ""
    summary = (
        f"Local analysis completed for {doc_label} "
        f"({count_label}{len(pages)} page(s), {len(local_chronology)} chronology item(s), "
        f"{len(local_contradictions)} local contradiction(s)). {reason}"
    )
    payload: Dict[str, Any] = {
        "source": "local-fallback",
        "model": model,
        "executive_summary": summary,
        "contradictions": local_contradictions or [],
        "statutory": local_statutory or [],
    }
    if error:
        payload["error"] = error
    return payload


def analyze_bundle_with_gemini(
    pages: List[Dict[str, Any]],
    local_chronology: List[Dict[str, Any]],
    local_contradictions: List[Dict[str, Any]],
    local_statutory: List[Dict[str, Any]],
    file_count: Optional[int] = None,
) -> Dict[str, Any]:
    if not GEMINI_API_KEY:
        return _build_local_fallback(
            pages=pages,
            local_chronology=local_chronology,
            local_contradictions=local_contradictions,
            local_statutory=local_statutory,
            reason="GEMINI_API_KEY not set in Backend/.env.",
            model=None,
            file_count=file_count,
        )

    bundle_excerpt = "\n\n".join(
        f"[{p.get('docName', 'doc')} p.{p.get('page', 1)}]\n{(p.get('text') or '')[:2500]}"
        for p in (pages or [])[:12]
    )

    prompt = f"""
You are a legal cross-examination analyst for Indian criminal case bundles (IPC / BNS / BNSS / BSA transition anchored to July 1, 2024).
Compare all documents together for cross-document contradictions (timestamps, locations, vehicles, witness statements, medical memos) and statutory regime checks.
Return ONLY valid JSON with this exact schema:
{{
  "executive_summary": "concise 2-3 sentence summary",
  "contradictions": [
    {{
      "id": "c-1",
      "title": "short title",
      "severity": "high|medium|low",
      "detail": "specific cross-document contradiction explaining both sides",
      "citations": ["doc_a.pdf p.1", "doc_b.pdf p.1"],
      "status": "Needs Manual Verification"
    }}
  ],
  "statutory": [
    {{
      "code": "e.g. BNS / IPC / BNSS section",
      "status": "Pre-Cutoff|Post-Cutoff|Transition Check",
      "note": "brief applicability note"
    }}
  ]
}}

Documents:
{bundle_excerpt}
""".strip()

    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{GEMINI_MODEL}:generateContent?key={GEMINI_API_KEY}"
    )
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.1},
    }

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            raw_body = resp.read().decode("utf-8")
        data = json.loads(raw_body)
        candidates = data.get("candidates") or []
        parts = (
            candidates[0].get("content", {}).get("parts", [])
            if candidates and isinstance(candidates[0], dict)
            else []
        )
        text = "".join(
            str(part.get("text", ""))
            for part in parts
            if isinstance(part, dict)
        )
        parsed = _extract_json_object(text)

        raw_contradictions = parsed.get("contradictions")
        contradictions = (
            raw_contradictions
            if isinstance(raw_contradictions, list) and raw_contradictions
            else (local_contradictions or [])
        )

        raw_statutory = parsed.get("statutory")
        statutory = (
            raw_statutory
            if isinstance(raw_statutory, list) and raw_statutory
            else (local_statutory or [])
        )

        summary = str(parsed.get("executive_summary") or "").strip()
        if not summary:
            summary = (
                f"Analyzed {len(pages)} page(s) and {len(local_chronology)} chronology event(s)."
            )

        return {
            "source": "gemini",
            "model": GEMINI_MODEL,
            "executive_summary": summary,
            "contradictions": contradictions,
            "statutory": statutory,
        }
    except urllib.error.HTTPError as exc:
        body = ""
        try:
            body = exc.read().decode("utf-8", errors="replace")[:300]
        except Exception:
            body = ""
        return _build_local_fallback(
            pages=pages,
            local_chronology=local_chronology,
            local_contradictions=local_contradictions,
            local_statutory=local_statutory,
            reason="Gemini HTTP error; fell back to local verification.",
            model=GEMINI_MODEL,
            error=f"HTTP {exc.code}: {body or exc.reason}",
            file_count=file_count,
        )
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError, ValueError, TypeError) as exc:
        return _build_local_fallback(
            pages=pages,
            local_chronology=local_chronology,
            local_contradictions=local_contradictions,
            local_statutory=local_statutory,
            reason="Gemini call fell back to local verification.",
            model=GEMINI_MODEL,
            error=str(exc),
            file_count=file_count,
        )


def generate_executive_brief(
    pages: Optional[List[Dict[str, Any]]] = None,
    chronology: Optional[List[Dict[str, Any]]] = None,
    contradictions: Optional[List[Dict[str, Any]]] = None,
    statutory: Optional[List[Dict[str, Any]]] = None,
    file_count: Optional[int] = None,
    **kwargs: Any,
) -> str:
    resolved_pages = pages if pages is not None else (kwargs.get("extracted_pages") or [])
    result = analyze_bundle_with_gemini(
        pages=resolved_pages,
        local_chronology=chronology or [],
        local_contradictions=contradictions or [],
        local_statutory=statutory or [],
        file_count=file_count,
    )
    return str(result.get("executive_summary") or "")