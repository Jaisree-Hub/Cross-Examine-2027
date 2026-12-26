import json
import sqlite3
from pathlib import Path
from typing import Any, Dict, List, Optional

DB_PATH = Path(__file__).resolve().parent / "crossexamine_hackathon.db"


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS cases (
                id TEXT PRIMARY KEY,
                case_number TEXT NOT NULL,
                title TEXT NOT NULL,
                court TEXT NOT NULL,
                crime_number TEXT NOT NULL,
                offense_date TEXT,
                payload_json TEXT NOT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.commit()


def upsert_case(record: Dict[str, Any]) -> Dict[str, Any]:
    init_db()
    case_id = str(record["id"])
    payload_str = json.dumps(record, ensure_ascii=False)
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO cases (id, case_number, title, court, crime_number, offense_date, payload_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                case_number = excluded.case_number,
                title = excluded.title,
                court = excluded.court,
                crime_number = excluded.crime_number,
                offense_date = excluded.offense_date,
                payload_json = excluded.payload_json,
                updated_at = CURRENT_TIMESTAMP
            """,
            (
                case_id,
                str(record.get("caseNumber", "CASE-PENDING")),
                str(record.get("title", "Untitled Dossier")),
                str(record.get("court", "Chamber Review")),
                str(record.get("crimeNumber", "Pending FIR")),
                record.get("offenseDate"),
                payload_str,
            ),
        )
        conn.commit()
    return record


def list_cases(query: str = "") -> List[Dict[str, Any]]:
    init_db()
    q = query.strip().lower()
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT payload_json FROM cases ORDER BY updated_at DESC"
        ).fetchall()

    results: List[Dict[str, Any]] = []
    for row in rows:
        try:
            item = json.loads(row["payload_json"])
        except json.JSONDecodeError:
            continue
        if not q or q in json.dumps(item, ensure_ascii=False).lower():
            results.append(item)
    return results


def get_case(case_id: str) -> Optional[Dict[str, Any]]:
    init_db()
    with get_connection() as conn:
        row = conn.execute(
            "SELECT payload_json FROM cases WHERE id = ?",
            (case_id,),
        ).fetchone()
    if not row:
        return None
    return json.loads(row["payload_json"])