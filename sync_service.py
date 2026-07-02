import sqlite3
import os
from datetime import datetime

from dotenv import load_dotenv

load_dotenv()

SCRAPER_DB_PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    os.getenv("SCRAPER_DB_PATH", "../app-layer-scraper-agent/scraper.db"),
)

from db import get_lead_by_scraper_post, create_lead, add_sync_log, get_last_sync


def _read_scraper_posts() -> list[dict]:
    """Read all posts from scraper.db that have phone numbers."""
    scraper_path = os.path.normpath(SCRAPER_DB_PATH)
    if not os.path.exists(scraper_path):
        raise FileNotFoundError(f"Scraper database not found: {scraper_path}")

    conn = sqlite3.connect(scraper_path)
    conn.row_factory = sqlite3.Row
    rows = conn.execute("""
        SELECT
            p.id              AS scraper_post_id,
            f.filename        AS source_filename,
            p.title           AS event_title,
            p.organizer       AS event_organizer,
            p.phones          AS phones,
            p.timeline_str    AS timeline_str,
            p.location        AS location,
            p.post_url        AS ig_link,
            p.emails          AS emails,
            p.contact_persons AS contact_persons,
            p.parse_status,
            p.kelengkapan
        FROM posts p
        JOIN files f ON f.id = p.file_id
        WHERE p.phones IS NOT NULL
           OR p.contact_persons IS NOT NULL
        ORDER BY p.id DESC
        LIMIT 1000
    """).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def sync_scraper_to_crm() -> dict:
    """
    Import leads from scraper.db into crm.db.
    Returns summary: {total, imported, skipped, no_phone}
    """
    try:
        posts = _read_scraper_posts()
    except FileNotFoundError as e:
        return {"total": 0, "imported": 0, "skipped": 0, "no_phone": 0, "error": str(e)}

    total = len(posts)
    imported = 0
    skipped = 0
    no_phone = 0

    for post in posts:
        scraper_id = post["scraper_post_id"]

        existing = get_lead_by_scraper_post(scraper_id)
        if existing:
            skipped += 1
            continue

        phones = post.get("phones") or ""
        phone = phones.split(",")[0].strip() if phones else None
        if not phone:
            no_phone += 1
            continue

        create_lead({
            "event_title": post.get("event_title") or "",
            "event_organizer": post.get("event_organizer") or "",
            "scraper_post_id": scraper_id,
            "source_filename": post.get("source_filename"),
            "current_phone": phone,
            "location": post.get("location"),
            "timeline_str": post.get("timeline_str"),
            "ig_link": post.get("ig_link"),
            "emails": post.get("emails"),
            "contact_persons": post.get("contact_persons"),
        })
        imported += 1

    status = "ok"
    error_msg = None
    add_sync_log(total, imported, skipped, no_phone, status, error_msg)

    return {
        "total": total,
        "imported": imported,
        "skipped": skipped,
        "no_phone": no_phone,
        "synced_at": datetime.now().isoformat(),
    }
