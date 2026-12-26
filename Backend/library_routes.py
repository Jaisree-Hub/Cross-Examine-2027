import sqlite3
import uuid
from typing import Any, Dict
from fastapi import APIRouter, HTTPException, Query
from database import DB_PATH, get_case, list_cases, upsert_case

router = APIRouter(prefix="/api/library", tags=["library"])


@router.get("")
def get_library(q: str = Query(default="")) -> Dict[str, Any]:
    cases = list_cases(q)
    return {"cases": cases, "total": len(cases)}


@router.get("/{case_id}")
def get_library_item(case_id: str) -> Dict[str, Any]:
    item = get_case(case_id)
    if not item:
        raise HTTPException(status_code=404, detail="Case not found")
    return item


@router.post("", status_code=201)
def save_library_item(dossier: Dict[str, Any]) -> Dict[str, Any]:
    record = dict(dossier)
    record["id"] = record.get("id") or str(uuid.uuid4())
    saved = upsert_case(record)
    return {"saved": saved, "total": len(list_cases())}


@router.delete("/{case_id}")
def delete_library_item(case_id: str) -> Dict[str, Any]:
    item = get_case(case_id)
    if not item:
        raise HTTPException(status_code=404, detail="Case not found")

    with sqlite3.connect(DB_PATH) as conn:
        cur = conn.execute(
            "DELETE FROM cases WHERE id = ? OR case_number = ?",
            (case_id, case_id),
        )
        conn.commit()

    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="Case not found")

    remaining = list_cases()
    return {"deleted": True, "id": case_id, "total": len(remaining)}