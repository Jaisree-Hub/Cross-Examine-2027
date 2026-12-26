import io
import re
from typing import Any, Dict, List
from pypdf import PdfReader


def detect_script(text: str) -> str:
    has_tamil = bool(re.search(r"[\u0B80-\u0BFF]", text))
    has_latin = bool(re.search(r"[A-Za-z]", text))
    if has_tamil and has_latin:
        return "Tamil + English"
    if has_tamil:
        return "Tamil OCR"
    return "English"


def extract_bundle_pages(filename: str, content_type: str, data: bytes) -> List[Dict[str, Any]]:
    lower_name = filename.lower()
    pages: List[Dict[str, Any]] = []

    if lower_name.endswith(".pdf") or content_type == "application/pdf":
        try:
            reader = PdfReader(io.BytesIO(data))
            for idx, page in enumerate(reader.pages):
                raw_text = (page.extract_text() or "").strip()
                text = raw_text or f"[Scanned PDF page {idx + 1} in {filename} — OCR hook ready]"
                pages.append(
                    {
                        "docName": filename,
                        "page": idx + 1,
                        "script": detect_script(text),
                        "section": "Header / Intake" if idx == 0 else f"Page {idx + 1} Extract",
                        "excerpt": text[:1500],
                        "tamilNote": text if re.search(r"[\u0B80-\u0BFF]", text) else "",
                    }
                )
        except Exception:
            fallback = f"[PDF parse fallback for {filename}]"
            pages.append(
                {
                    "docName": filename,
                    "page": 1,
                    "script": "English",
                    "section": "Fallback Extract",
                    "excerpt": fallback,
                    "tamilNote": "",
                }
            )
    else:
        text = data.decode("utf-8", errors="replace").strip() or "[Empty TXT file]"
        chunks = [c.strip() for c in text.split("\f") if c.strip()] or [text]
        for idx, chunk in enumerate(chunks):
            pages.append(
                {
                    "docName": filename,
                    "page": idx + 1,
                    "script": detect_script(chunk),
                    "section": "Header / Intake" if idx == 0 else f"Segment {idx + 1}",
                    "excerpt": chunk[:1500],
                    "tamilNote": chunk if re.search(r"[\u0B80-\u0BFF]", chunk) else "",
                }
            )

    return pages