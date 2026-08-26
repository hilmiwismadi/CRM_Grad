import sqlite3
import os
import json
from datetime import datetime
from contextlib import contextmanager
from typing import Optional, Any

import constants
from dotenv import load_dotenv

load_dotenv()

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), os.getenv("CRM_DB_PATH", "crm.db"))


def _get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


@contextmanager
def get_conn():
    conn = _get_conn()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    with _get_conn() as conn:
        # Migrations for existing databases (must run before CREATE INDEX)
        try:
            conn.execute("ALTER TABLE lead_chats ADD COLUMN contact_phone TEXT")
        except sqlite3.OperationalError:
            pass
        try:
            conn.execute("ALTER TABLE message_templates ADD COLUMN pdf_path TEXT DEFAULT ''")
        except sqlite3.OperationalError:
            pass
        try:
            conn.execute("ALTER TABLE leads ADD COLUMN deal_info TEXT DEFAULT '{}'")
        except sqlite3.OperationalError:
            pass
        try:
            conn.execute("ALTER TABLE leads ADD COLUMN source TEXT DEFAULT 'scraped'")
            # Backfill: leads without a scraper origin are manually added
            conn.execute("UPDATE leads SET source = 'manual' WHERE scraper_post_id IS NULL")
        except sqlite3.OperationalError:
            pass
        try:
            # event_date = the day the interaction pertains to (kanban); created_at = real logged time (history)
            conn.execute("ALTER TABLE lead_activity ADD COLUMN event_date TEXT")
            conn.execute("UPDATE lead_activity SET event_date = date(created_at) WHERE event_date IS NULL")
        except sqlite3.OperationalError:
            pass
        try:
            # Folder deep-links (/sop/<slug>) — added after sop_folders already existed on some
            # local DBs; fresh installs get `slug` straight from CREATE TABLE below, so this
            # ALTER fails (column exists) and is silently skipped there.
            conn.execute("ALTER TABLE sop_folders ADD COLUMN slug TEXT")
            for row in conn.execute("SELECT id, name FROM sop_folders WHERE slug IS NULL").fetchall():
                base = _slugify(row["name"])
                slug, i = base, 2
                while conn.execute("SELECT id FROM sop_folders WHERE slug = ? AND id != ?", (slug, row["id"])).fetchone():
                    slug = f"{base}-{i}"; i += 1
                conn.execute("UPDATE sop_folders SET slug = ? WHERE id = ?", (slug, row["id"]))
        except sqlite3.OperationalError:
            pass
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS leads (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                event_title     TEXT NOT NULL,
                event_organizer TEXT NOT NULL DEFAULT '',
                scraper_post_id INTEGER,
                source_filename TEXT,

                current_phone   TEXT,
                current_name    TEXT,
                current_role    TEXT,

                location        TEXT,
                timeline_str    TEXT,
                ig_link         TEXT,
                emails          TEXT,
                contact_persons TEXT,

                pipeline_stage  TEXT NOT NULL DEFAULT 'LEAD',
                last_contact    TEXT,
                follow_up_due   TEXT,
                notes           TEXT,
                metadata_json   TEXT DEFAULT '{}',
                deal_info       TEXT DEFAULT '{}',

                created_at      TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE INDEX IF NOT EXISTS idx_leads_stage ON leads(pipeline_stage);
            CREATE INDEX IF NOT EXISTS idx_leads_phone ON leads(current_phone);
            CREATE INDEX IF NOT EXISTS idx_leads_title ON leads(event_title);
            CREATE INDEX IF NOT EXISTS idx_leads_organizer ON leads(event_organizer);
            CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_scraper_post ON leads(scraper_post_id) WHERE scraper_post_id IS NOT NULL;

            CREATE TABLE IF NOT EXISTS lead_chats (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                lead_id         INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
                message         TEXT NOT NULL,
                is_outgoing     INTEGER NOT NULL DEFAULT 1,
                is_llm_generated INTEGER NOT NULL DEFAULT 0,
                sent_via_wa     INTEGER NOT NULL DEFAULT 0,
                template_id     TEXT,
                contact_phone   TEXT,
                timestamp       TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE INDEX IF NOT EXISTS idx_chats_lead ON lead_chats(lead_id);
            CREATE INDEX IF NOT EXISTS idx_chats_ts ON lead_chats(timestamp);
            CREATE INDEX IF NOT EXISTS idx_chats_phone ON lead_chats(contact_phone);

            CREATE TABLE IF NOT EXISTS contact_nodes (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                lead_id     INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
                parent_id   INTEGER REFERENCES contact_nodes(id) ON DELETE SET NULL,

                name        TEXT,
                phone       TEXT NOT NULL,
                role        TEXT,
                year        INTEGER,
                is_first_hand INTEGER NOT NULL DEFAULT 0,
                notes       TEXT,

                added_at    TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE INDEX IF NOT EXISTS idx_contacts_lead ON contact_nodes(lead_id);
            CREATE INDEX IF NOT EXISTS idx_contacts_parent ON contact_nodes(parent_id);

            CREATE TABLE IF NOT EXISTS message_templates (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                name        TEXT NOT NULL UNIQUE,
                category    TEXT NOT NULL,
                message     TEXT NOT NULL,
                variables   TEXT NOT NULL DEFAULT '[]',
                llm_context TEXT,
                enabled     INTEGER NOT NULL DEFAULT 1,

                created_at  TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE INDEX IF NOT EXISTS idx_templates_category ON message_templates(category);

            CREATE TABLE IF NOT EXISTS sync_log (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                synced_at   TEXT NOT NULL DEFAULT (datetime('now')),
                posts_total INTEGER NOT NULL DEFAULT 0,
                posts_imported INTEGER NOT NULL DEFAULT 0,
                posts_skipped  INTEGER NOT NULL DEFAULT 0,
                posts_no_phone INTEGER NOT NULL DEFAULT 0,
                status      TEXT NOT NULL DEFAULT 'ok',
                error_msg   TEXT
            );

            CREATE TABLE IF NOT EXISTS internal_id_map (
                internal_id  TEXT PRIMARY KEY,
                lead_id      INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
                lead_phone   TEXT,
                source       TEXT NOT NULL DEFAULT 'auto',  -- auto | manual
                first_seen   TEXT NOT NULL DEFAULT (datetime('now')),
                last_seen    TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE INDEX IF NOT EXISTS idx_iim_lead ON internal_id_map(lead_id);

            CREATE TABLE IF NOT EXISTS sales_reports (
                id           INTEGER PRIMARY KEY AUTOINCREMENT,
                period_start TEXT NOT NULL,
                period_end   TEXT NOT NULL,
                report_data  TEXT NOT NULL DEFAULT '{}',
                notes        TEXT,
                created_at   TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- ─── Daily SOP Tracker (additive) ───────────────────────
            CREATE TABLE IF NOT EXISTS users (
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                username      TEXT NOT NULL UNIQUE,
                display_name  TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                role          TEXT NOT NULL DEFAULT 'sales',   -- 'sales' | 'manager'
                active        INTEGER NOT NULL DEFAULT 1,
                must_change_pw INTEGER NOT NULL DEFAULT 0,
                created_at    TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS lead_states (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                lead_id         INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
                condition       TEXT NOT NULL,   -- new_lead | reply_standard | reply_prev_year
                tag             TEXT NOT NULL,   -- see constants.SOP_TAGS
                contact_node_id INTEGER REFERENCES contact_nodes(id) ON DELETE SET NULL,
                user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
                fu_datetime     TEXT,
                gmeet_datetime  TEXT,
                note            TEXT,
                is_active       INTEGER NOT NULL DEFAULT 1,
                created_at      TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE INDEX IF NOT EXISTS idx_lead_states_lead ON lead_states(lead_id);
            CREATE INDEX IF NOT EXISTS idx_lead_states_tag  ON lead_states(tag);

            CREATE TABLE IF NOT EXISTS lead_activity (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                lead_id         INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
                lead_state_id   INTEGER,
                action          TEXT NOT NULL,   -- add_state | remove_state | set_fu | set_gmeet | add_contact | manual_lead
                condition       TEXT,
                tag             TEXT,
                contact_node_id INTEGER,
                user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
                detail          TEXT,
                event_date      TEXT,
                created_at      TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE INDEX IF NOT EXISTS idx_activity_lead ON lead_activity(lead_id);
            CREATE INDEX IF NOT EXISTS idx_activity_day  ON lead_activity(created_at);
            CREATE INDEX IF NOT EXISTS idx_activity_user ON lead_activity(user_id);

            CREATE TABLE IF NOT EXISTS app_settings (
                key         TEXT PRIMARY KEY,
                value       TEXT NOT NULL,
                updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- ─── SOP Internal / Client FAQ knowledge base (additive) ──
            CREATE TABLE IF NOT EXISTS sop_folders (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                audience    TEXT NOT NULL,   -- 'internal' | 'client'
                name        TEXT NOT NULL,
                slug        TEXT,            -- e.g. 'offer' -> /sop/offer ; unique, app-generated
                parent_id   INTEGER REFERENCES sop_folders(id) ON DELETE CASCADE,
                order_index INTEGER NOT NULL DEFAULT 0,
                created_at  TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE INDEX IF NOT EXISTS idx_sop_folders_audience ON sop_folders(audience);
            CREATE INDEX IF NOT EXISTS idx_sop_folders_parent   ON sop_folders(parent_id);
            CREATE INDEX IF NOT EXISTS idx_sop_folders_slug     ON sop_folders(slug);

            CREATE TABLE IF NOT EXISTS sop_articles (
                id           INTEGER PRIMARY KEY AUTOINCREMENT,
                folder_id    INTEGER NOT NULL REFERENCES sop_folders(id) ON DELETE CASCADE,
                audience     TEXT NOT NULL,   -- denormalized copy of folder.audience
                title        TEXT NOT NULL,
                slug         TEXT NOT NULL UNIQUE,
                summary      TEXT,
                is_published INTEGER NOT NULL DEFAULT 1,
                order_index  INTEGER NOT NULL DEFAULT 0,
                created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
                created_at   TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE INDEX IF NOT EXISTS idx_sop_articles_folder ON sop_articles(folder_id);
            CREATE INDEX IF NOT EXISTS idx_sop_articles_slug   ON sop_articles(slug);

            CREATE TABLE IF NOT EXISTS sop_steps (
                id                INTEGER PRIMARY KEY AUTOINCREMENT,
                article_id        INTEGER NOT NULL REFERENCES sop_articles(id) ON DELETE CASCADE,
                parent_id         INTEGER REFERENCES sop_steps(id) ON DELETE CASCADE,
                order_index       INTEGER NOT NULL DEFAULT 0,
                title             TEXT NOT NULL,
                description_html  TEXT,
                created_at        TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE INDEX IF NOT EXISTS idx_sop_steps_article ON sop_steps(article_id);
            CREATE INDEX IF NOT EXISTS idx_sop_steps_parent  ON sop_steps(parent_id);
        """)

# ─── LEAD CRUD ───────────────────────────────────────────────

def list_leads(
    stage: Optional[str] = None,
    search: Optional[str] = None,
    order_by: str = "created_at DESC",
    limit: int = 500,
    offset: int = 0,
) -> list[dict]:
    clauses: list[str] = []
    params: list[Any] = []

    if stage and stage != "ALL":
        clauses.append("pipeline_stage = ?")
        params.append(stage)
    if search:
        clauses.append("(event_title LIKE ? OR event_organizer LIKE ? OR current_phone LIKE ?)")
        like = f"%{search}%"
        params.extend([like, like, like])

    where = "WHERE " + " AND ".join(clauses) if clauses else ""
    sql = f"SELECT * FROM leads {where} ORDER BY {order_by} LIMIT ? OFFSET ?"
    params.extend([limit, offset])

    with get_conn() as conn:
        rows = conn.execute(sql, params).fetchall()
    return [dict(r) for r in rows]


def get_lead(lead_id: int) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
    return dict(row) if row else None


def get_leads_by_ids(lead_ids: list[int]) -> list[dict]:
    """Fetch multiple leads by their IDs."""
    if not lead_ids:
        return []
    with get_conn() as conn:
        placeholders = ",".join("?" for _ in lead_ids)
        rows = conn.execute(
            f"SELECT * FROM leads WHERE id IN ({placeholders})", lead_ids
        ).fetchall()
    return [dict(r) for r in rows]


def get_leads_tooltip_data(lead_ids: list[int]) -> list[dict]:
    """Fetch lightweight tooltip data for multiple leads (only essential fields)."""
    if not lead_ids:
        return []
    with get_conn() as conn:
        placeholders = ",".join("?" for _ in lead_ids)
        rows = conn.execute(
            f"""SELECT
                id, event_title, event_organizer, current_phone, current_name,
                location, timeline_str, notes, pipeline_stage, ig_link
            FROM leads WHERE id IN ({placeholders})""",
            lead_ids
        ).fetchall()
    return [dict(r) for r in rows]


def search_lead_by_name(name: str) -> Optional[dict]:
    """Search for a lead by event title or organizer name (for tooltip lookups)."""
    if not name:
        return None
    with get_conn() as conn:
        # Try exact match first
        row = conn.execute(
            """SELECT
                id, event_title, event_organizer, current_phone, current_name,
                location, timeline_str, notes, pipeline_stage, ig_link
            FROM leads
            WHERE event_title = ? OR event_organizer = ?
            LIMIT 1""",
            (name, name)
        ).fetchone()

        # If no exact match, try partial match
        if not row:
            like_pattern = f"%{name}%"
            row = conn.execute(
                """SELECT
                    id, event_title, event_organizer, current_phone, current_name,
                    location, timeline_str, notes, pipeline_stage
                FROM leads
                WHERE event_title LIKE ? OR event_organizer LIKE ?
                LIMIT 1""",
                (like_pattern, like_pattern)
            ).fetchone()

    return dict(row) if row else None


def create_lead(data: dict) -> dict:
    data["created_at"] = datetime.now().isoformat()
    data["updated_at"] = data["created_at"]
    data.setdefault("pipeline_stage", "LEAD")
    data.setdefault("event_organizer", "")
    data.setdefault("metadata_json", "{}")

    columns = ", ".join(data.keys())
    placeholders = ", ".join("?" for _ in data)
    values = list(data.values())

    with get_conn() as conn:
        cur = conn.execute(f"INSERT INTO leads ({columns}) VALUES ({placeholders})", values)
        data["id"] = cur.lastrowid
    return data


def update_lead(lead_id: int, data: dict) -> Optional[dict]:
    data["updated_at"] = datetime.now().isoformat()
    sets = ", ".join(f"{k} = ?" for k in data)
    values = list(data.values()) + [lead_id]

    with get_conn() as conn:
        conn.execute(f"UPDATE leads SET {sets} WHERE id = ?", values)
    return get_lead(lead_id)


def delete_lead(lead_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM leads WHERE id = ?", (lead_id,))
    return cur.rowcount > 0


def get_lead_by_scraper_post(scraper_post_id: int) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM leads WHERE scraper_post_id = ?", (scraper_post_id,)
        ).fetchone()
    return dict(row) if row else None


# ─── CHAT CRUD ────────────────────────────────────────────────

def list_chats(lead_id: int, contact_phone: Optional[str] = None) -> list[dict]:
    # NOTE: contact_phone is intentionally ignored. A lead room shows the full
    # conversation history for that lead, regardless of which phone (primary
    # current_phone, a contact node, or a tentative LID-fallback) sent each
    # message. The previous strict equality filter (contact_phone = ?) caused
    # messages to silently disappear from the chat room whenever the lead s
    # current_phone changed (e.g. after switching contact nodes) or when an
    # incoming message was saved with a different contact_phone than the
    # lead s current_phone. See 'mismatch incoming messages' bug.
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM lead_chats WHERE lead_id = ? ORDER BY timestamp ASC",
            (lead_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def add_chat(lead_id: int, message: str, is_outgoing: bool = True,
             is_llm: bool = False, sent_wa: bool = False,
             template_id: Optional[str] = None,
             contact_phone: Optional[str] = None) -> dict:
    with get_conn() as conn:
        # Dedup: skip if same lead+msg+direction within last 60s
        cur = conn.execute(
            """SELECT id FROM lead_chats
               WHERE lead_id=? AND message=? AND is_outgoing=?
               AND timestamp >= datetime('now','-1 minute')
               LIMIT 1""",
            (lead_id, message, int(is_outgoing)),
        )
        if cur.fetchone():
            return {"id": -1, "skipped": True}  # duplicate, skip
        
        cur = conn.execute(
            """INSERT INTO lead_chats (lead_id, message, is_outgoing, is_llm_generated, sent_via_wa, template_id, contact_phone)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (lead_id, message, int(is_outgoing), int(is_llm), int(sent_wa), template_id, contact_phone),
        )
        row = conn.execute("SELECT * FROM lead_chats WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


# ─── CONTACT CHAIN CRUD ───────────────────────────────────────

def list_contact_nodes(lead_id: int) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM contact_nodes WHERE lead_id = ? ORDER BY id ASC",
            (lead_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def add_contact_node(lead_id: int, phone: str, parent_id: Optional[int] = None,
                     name: Optional[str] = None, role: Optional[str] = None,
                     year: Optional[int] = None, is_first_hand: bool = False,
                     notes: Optional[str] = None) -> dict:
    with get_conn() as conn:
        cur = conn.execute(
            """INSERT INTO contact_nodes (lead_id, parent_id, name, phone, role, year, is_first_hand, notes)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (lead_id, parent_id, name, phone, role, year, int(is_first_hand), notes),
        )
        row = conn.execute("SELECT * FROM contact_nodes WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


def update_contact_node(node_id: int, data: dict) -> Optional[dict]:
    sets = ", ".join(f"{k} = ?" for k in data)
    values = list(data.values()) + [node_id]
    with get_conn() as conn:
        conn.execute(f"UPDATE contact_nodes SET {sets} WHERE id = ?", values)
        row = conn.execute("SELECT * FROM contact_nodes WHERE id = ?", (node_id,)).fetchone()
    return dict(row) if row else None


def delete_contact_node(node_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM contact_nodes WHERE id = ?", (node_id,))
    return cur.rowcount > 0


# ─── TEMPLATE CRUD ────────────────────────────────────────────

def list_templates(category: Optional[str] = None) -> list[dict]:
    if category:
        with get_conn() as conn:
            rows = conn.execute(
                "SELECT * FROM message_templates WHERE enabled = 1 AND category = ? ORDER BY id",
                (category,),
            ).fetchall()
    else:
        with get_conn() as conn:
            rows = conn.execute(
                "SELECT * FROM message_templates WHERE enabled = 1 ORDER BY category, id"
            ).fetchall()
    return [dict(r) for r in rows]


def get_template(template_id: int) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM message_templates WHERE id = ?", (template_id,)).fetchone()
    return dict(row) if row else None


def create_template(data: dict) -> dict:
    data.setdefault("variables", "[]")
    with get_conn() as conn:
        cols = ", ".join(data.keys())
        placeholders = ", ".join("?" for _ in data)
        cur = conn.execute(f"INSERT INTO message_templates ({cols}) VALUES ({placeholders})", list(data.values()))
        row = conn.execute("SELECT * FROM message_templates WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


def update_template(template_id: int, data: dict) -> Optional[dict]:
    allowed = {"name", "category", "message", "variables", "llm_context", "enabled", "pdf_path"}
    updates = {k: v for k, v in data.items() if k in allowed and v is not None}
    if not updates:
        return None
    with get_conn() as conn:
        set_clause = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE message_templates SET {set_clause} WHERE id = ?", [*updates.values(), template_id])
        row = conn.execute("SELECT * FROM message_templates WHERE id = ?", (template_id,)).fetchone()
    return dict(row) if row else None


# ─── INTERNAL ID MAPPING ─────────────────────────────────────

def get_lead_by_internal_id(internal_id: str) -> Optional[dict]:
    """Look up a lead by WhatsApp internal ID. Returns lead dict or None."""
    with get_conn() as conn:
        row = conn.execute(
            """SELECT l.* FROM leads l
               JOIN internal_id_map m ON m.lead_id = l.id
               WHERE m.internal_id = ?""",
            (internal_id,),
        ).fetchone()
        if row:
            # Update last_seen
            conn.execute(
                "UPDATE internal_id_map SET last_seen = datetime('now') WHERE internal_id = ?",
                (internal_id,),
            )
        return dict(row) if row else None


def map_internal_id(internal_id: str, lead_id: int, lead_phone: str = "", source: str = "auto") -> bool:
    """Persist mapping: WhatsApp internal ID → lead.

    Returns True if the mapping was written/updated, False if it was skipped.

    Guard against overwriting an EXISTING mapping to a DIFFERENT lead when
    source='auto'. This prevents Layer 3/4 fallbacks from re-assigning an LID
    that's already correctly mapped elsewhere. Only source='manual' (user-driven
    via UI) can override an existing mapping.

    Cases:
      - No existing row            → INSERT (any source)
      - Existing row, same lead_id → UPDATE last_seen (and lead_phone if given)
      - Existing row, diff lead_id, source='auto'  → SKIP (return False, log warning)
      - Existing row, diff lead_id, source='manual' → OVERWRITE
    """
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT lead_id, lead_phone FROM internal_id_map WHERE internal_id = ?", (internal_id,)
        ).fetchone()
        if existing:
            existing_lead_id = existing["lead_id"]
            existing_phone = existing["lead_phone"]
            if existing_lead_id != lead_id and source != "manual":
                # Refuse to overwrite — keep existing mapping intact.
                # Layer fallbacks should never re-assign an LID that's already known.
                return False
            # Same lead, or manual override — update phone + last_seen
            new_phone = lead_phone if lead_phone else existing_phone
            conn.execute(
                """UPDATE internal_id_map
                   SET lead_id = ?, lead_phone = ?, source = ?, last_seen = datetime('now')
                   WHERE internal_id = ?""",
                (lead_id, new_phone, source, internal_id),
            )
        else:
            conn.execute(
                """INSERT OR REPLACE INTO internal_id_map (internal_id, lead_id, lead_phone, source, first_seen, last_seen)
                   VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))""",
                (internal_id, lead_id, lead_phone, source),
            )
        return True


def get_pending_leads(phone_numbers: list[str], minutes: int = 5) -> list[dict]:
    """Get leads we recently sent to (by phone), expecting a reply."""
    with get_conn() as conn:
        placeholders = ",".join("?" for _ in phone_numbers)
        rows = conn.execute(
            f"""SELECT * FROM leads
                WHERE current_phone IN ({placeholders})
                  AND last_contact IS NOT NULL
                  AND last_contact >= datetime('now', ?)
                ORDER BY last_contact DESC""",
            [*phone_numbers, f"-{minutes} minutes"],
        ).fetchall()
    return [dict(r) for r in rows]


def get_all_mappings() -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM internal_id_map ORDER BY last_seen DESC").fetchall()
    return [dict(r) for r in rows]


# ─── APP SETTINGS (key/value) ──────────────────────────────────

DEFAULT_REJECTION_REASONS = ["Pencairan 3x24 Jam", "Platform Fee Mahal", "Other"]


def get_rejection_reasons() -> list[str]:
    """User-editable preset list for the Rejected-lead reason dropdown
    (see set_rejection_reasons). Falls back to the shipped defaults until
    someone edits the list from the analytics page."""
    with get_conn() as conn:
        row = conn.execute("SELECT value FROM app_settings WHERE key = 'rejection_reasons'").fetchone()
    if not row:
        return list(DEFAULT_REJECTION_REASONS)
    try:
        reasons = json.loads(row["value"])
        return reasons if isinstance(reasons, list) and reasons else list(DEFAULT_REJECTION_REASONS)
    except (ValueError, TypeError):
        return list(DEFAULT_REJECTION_REASONS)


def set_rejection_reasons(reasons: list[str], renames: Optional[dict[str, str]] = None) -> list[str]:
    """Replace the preset reason list. 'Other' is always kept as the last
    entry so there's always a free-text fallback even if the list is edited
    down to nothing else.

    `renames` (old label -> new label) retroactively relabels that reason on
    every already-rejected lead that has it, BEFORE the new list is saved —
    so editing a preset in place (e.g. "Platform Fee Mahal" -> "Platform Fee")
    doesn't fork history into two look-alike bars in rejection_reasons_breakdown()
    (the old label orphaned on old leads, the new one only on leads rejected
    after the edit)."""
    if renames:
        for old, new in renames.items():
            rename_rejection_reason(old, new)
    cleaned = [r.strip() for r in reasons if r and r.strip() and r.strip() != "Other"]
    cleaned.append("Other")
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO app_settings (key, value, updated_at) VALUES ('rejection_reasons', ?, datetime('now'))
               ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at""",
            (json.dumps(cleaned),),
        )
    return cleaned


def rename_rejection_reason(old: str, new: str) -> int:
    """Relabel one reason string across every already-rejected lead's stored
    detail (reasons list, preserving notes) — old -> new, deduped per-lead so
    a lead that already independently has the new label doesn't end up with
    it twice. Returns how many leads were touched."""
    old, new = (old or "").strip(), (new or "").strip()
    if not old or not new or old == new:
        return 0
    changed = 0
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, detail FROM lead_activity WHERE tag = 'rejected' AND detail IS NOT NULL"
        ).fetchall()
        for row in rows:
            d = _parse_rejection_detail(row["detail"])
            if old not in d["reasons"]:
                continue
            relabeled, seen = [], set()
            for r in d["reasons"]:
                r = new if r == old else r
                if r not in seen:
                    relabeled.append(r); seen.add(r)
            conn.execute(
                "UPDATE lead_activity SET detail = ? WHERE id = ?",
                (json.dumps({"reasons": relabeled, "notes": d["notes"]}), row["id"]),
            )
            changed += 1
    return changed


# ─── SALES REPORTS ────────────────────────────────────────────

FINAL_COLS = {"next_year", "ghosted", "deal", "rejected"}


def _funnel_classification(start_date: Optional[str] = None, end_date: Optional[str] = None) -> dict:
    """Shared pass over lead_activity — classifies each lead into exactly one
    funnel bucket (no duplicates). Powers overall_funnel_stats(),
    rejection_reasons_breakdown() and period_funnel_stats() so all three agree.

    Built from the FULL lead_activity history by default (every week since the
    start, not just the current one) — the same column-defining tags
    daily_kanban() uses. Pass start_date/end_date to scope it to one period
    instead (used for the weekly trend). This intentionally replaces the old
    leads.pipeline_stage-based summary: pipeline_stage is never updated for the
    follow_up/next_year kanban columns (only no_reply/gmeet/terminal-drag tags
    advance it — see constants.TAG_STAGE), so it silently under-reported those
    two buckets.

    Classification per lead (last-write-wins among activity rows, chronological):
      - no column-defining tag (in this window)  -> not counted (not_approached)
      - reached a FINAL column (next_year/ghosted/deal/rejected) at least once
        -> that final bucket (most recent final tag wins if it moved more than once)
      - else reached 'gmeet' at least once      -> gmeet
      - else (approached / follow_up tags only) -> follow_up  (the "still pending" bucket)

    'rejected' only counts as a real rejection if the lead had already reached
    Gmeet by that point — a lead cut off before ever meeting hasn't actually
    been pitched-and-declined, so it's downgraded to 'next_year' (retry next
    cycle) instead. This also drops it out of rejection_reasons_breakdown() /
    rejected_leads_list(), which both key off last_final_col == 'rejected'.
    """
    query = """SELECT a.lead_id, a.tag, a.detail, a.created_at
               FROM lead_activity a
               WHERE a.tag IS NOT NULL AND a.action IN ('add_state', 'classify', 'move', 'add_to_board')"""
    params: tuple = ()
    if start_date and end_date:
        query += " AND COALESCE(a.event_date, date(a.created_at)) BETWEEN ? AND ?"
        params = (start_date, end_date)
    query += " ORDER BY a.id ASC"

    with get_conn() as conn:
        rows = conn.execute(query, params).fetchall()

    ever_approached: set = set()
    reached_gmeet: set = set()
    last_activity_at: dict = {}   # lead_id -> created_at of its most recent column-defining row (any column)
    last_final_col: dict = {}     # lead_id -> final column (chronologically last one wins)
    last_final_detail: dict = {}  # lead_id -> that final activity row's detail (e.g. rejection reason)
    last_final_at: dict = {}      # lead_id -> that final activity row's created_at
    for r in rows:
        col = constants.TAG_COLUMN.get(r["tag"])
        if not col:
            continue  # annotation tag (send_pdf_link etc.) — doesn't move the funnel
        lead = r["lead_id"]
        ever_approached.add(lead)
        last_activity_at[lead] = r["created_at"]
        if col in FINAL_COLS:
            if col == "rejected" and lead not in reached_gmeet:
                col = "next_year"
            last_final_col[lead] = col
            last_final_detail[lead] = r["detail"]
            last_final_at[lead] = r["created_at"]
        elif col == "gmeet":
            reached_gmeet.add(lead)

    return {
        "ever_approached": ever_approached,
        "reached_gmeet": reached_gmeet,
        "last_activity_at": last_activity_at,
        "last_final_col": last_final_col,
        "last_final_detail": last_final_detail,
        "last_final_at": last_final_at,
    }


def _bucketize(c: dict) -> dict:
    buckets = {"follow_up": 0, "gmeet": 0, "next_year": 0, "ghosted": 0, "deal": 0, "rejected": 0}
    for lead in c["ever_approached"]:
        if lead in c["last_final_col"]:
            buckets[c["last_final_col"][lead]] += 1
        elif lead in c["reached_gmeet"]:
            buckets["gmeet"] += 1
        else:
            buckets["follow_up"] += 1
    return {"approached": len(c["ever_approached"]), **buckets}


def overall_funnel_stats() -> dict:
    """All-time funnel classification (see _funnel_classification), one lead
    counted in exactly one bucket — powers the /salesreport summary strip.

    Also includes ever_gmeet: how many approached leads had a gmeet meeting at
    ANY point, even if they later moved on to Deal/Rejected (unlike the
    mutually-exclusive 'gmeet' bucket above, which only counts leads still
    sitting at Gmeet). Used for the analytics page's Meeting Rate stat.
    """
    with get_conn() as conn:
        total_leads = conn.execute("SELECT COUNT(*) FROM leads").fetchone()[0]
    c = _funnel_classification()
    stats = _bucketize(c)
    return {
        "total_leads": total_leads,
        "not_approached": total_leads - stats["approached"],
        "ever_gmeet": len(c["reached_gmeet"]),
        **stats,
    }


def period_funnel_stats(start_date: str, end_date: str) -> dict:
    """Same classification as overall_funnel_stats but scoped to a date window
    (event_date/created_at within [start_date, end_date]) — used for the
    weekly conversion trend on the analytics page."""
    return _bucketize(_funnel_classification(start_date, end_date))


def funnel_leads_by_bucket() -> dict[str, list[dict]]:
    """Every lead, grouped into the same buckets as overall_funnel_stats(),
    each entry carrying identity fields + an 'at' timestamp (when the lead
    entered that bucket) so the All-Time Lead Breakdown bar can expand into a
    chronological (oldest-first) list per bucket on click."""
    c = _funnel_classification()
    with get_conn() as conn:
        lead_rows = conn.execute(
            "SELECT id, event_title, event_organizer, current_name, current_phone, created_at FROM leads"
        ).fetchall()

    buckets: dict[str, list] = {k: [] for k in
        ("not_approached", "follow_up", "gmeet", "next_year", "ghosted", "deal", "rejected")}
    for row in lead_rows:
        lead_id = row["id"]
        if lead_id not in c["ever_approached"]:
            bucket, at = "not_approached", row["created_at"]
        elif lead_id in c["last_final_col"]:
            bucket, at = c["last_final_col"][lead_id], c["last_final_at"][lead_id]
        elif lead_id in c["reached_gmeet"]:
            bucket, at = "gmeet", c["last_activity_at"].get(lead_id)
        else:
            bucket, at = "follow_up", c["last_activity_at"].get(lead_id)
        buckets[bucket].append({
            "lead_id": lead_id,
            "event_title": row["event_title"],
            "event_organizer": row["event_organizer"],
            "current_name": row["current_name"],
            "current_phone": row["current_phone"],
            "at": at,
        })
    for lst in buckets.values():
        lst.sort(key=lambda x: x["at"] or "")
    return buckets


def _parse_rejection_detail(detail: Optional[str]) -> dict:
    """Rejection detail is stored as {"reasons": [...], "notes": "..."} JSON.
    Falls back for older rows: a bare JSON array (pre-notes) or plain text
    like "Rejected" (pre-multi-reason), so historical data still displays
    correctly."""
    if not detail:
        return {"reasons": [], "notes": ""}
    try:
        parsed = json.loads(detail)
        if isinstance(parsed, dict):
            reasons = parsed.get("reasons") or []
            return {"reasons": [str(x) for x in reasons if x], "notes": str(parsed.get("notes") or "")}
        if isinstance(parsed, list):
            return {"reasons": [str(x) for x in parsed if x], "notes": ""}
    except (ValueError, TypeError):
        pass
    return {"reasons": [detail], "notes": ""}


def rejection_reasons_breakdown() -> list[dict]:
    """Count of REASON TAGS (not leads) across all currently-rejected leads —
    a lead with 2 reasons contributes to 2 bars, so this total can exceed the
    rejected-lead count. That's intentional: it's a tally of why, not who."""
    c = _funnel_classification()
    counts: dict = {}
    for lead, col in c["last_final_col"].items():
        if col != "rejected":
            continue
        reasons = _parse_rejection_detail(c["last_final_detail"].get(lead))["reasons"] or ["Unspecified"]
        for reason in reasons:
            counts[reason] = counts.get(reason, 0) + 1
    return sorted(
        ({"reason": k, "count": v} for k, v in counts.items()),
        key=lambda x: -x["count"],
    )


def rejected_leads_list() -> list[dict]:
    """Every lead currently classified 'rejected' — identity + the reasons
    (plural) and free-text notes captured at reject-time + when — for the
    Rejection Reasons list on the analytics page (and its inline editors).
    Sorted oldest-first so the page can number rows chronologically (#1 =
    first rejection)."""
    c = _funnel_classification()
    rejected_ids = [lead for lead, col in c["last_final_col"].items() if col == "rejected"]
    if not rejected_ids:
        return []
    placeholders = ",".join("?" * len(rejected_ids))
    with get_conn() as conn:
        rows = conn.execute(
            f"""SELECT id, event_title, event_organizer, current_name, current_phone
                FROM leads WHERE id IN ({placeholders})""",
            rejected_ids,
        ).fetchall()
    leads_by_id = {r["id"]: dict(r) for r in rows}
    out = []
    for lid in rejected_ids:
        d = _parse_rejection_detail(c["last_final_detail"].get(lid))
        out.append({
            "lead_id": lid,
            "event_title": leads_by_id.get(lid, {}).get("event_title"),
            "event_organizer": leads_by_id.get(lid, {}).get("event_organizer"),
            "current_name": leads_by_id.get(lid, {}).get("current_name"),
            "current_phone": leads_by_id.get(lid, {}).get("current_phone"),
            "reasons": d["reasons"] or ["Unspecified"],
            "notes": d["notes"],
            "rejected_at": c["last_final_at"].get(lid),
        })
    out.sort(key=lambda x: x["rejected_at"] or "")
    return out


def _rejection_row(lead_id: int) -> tuple:
    """(activity_row_id, current {"reasons", "notes"}) for a lead's most
    recent rejection, or (None, empty) if it was never rejected."""
    with get_conn() as conn:
        row = conn.execute(
            """SELECT id, detail FROM lead_activity
               WHERE lead_id = ? AND tag = 'rejected' AND action IN ('classify', 'move')
               ORDER BY id DESC LIMIT 1""",
            (lead_id,),
        ).fetchone()
    if not row:
        return None, {"reasons": [], "notes": ""}
    return row["id"], _parse_rejection_detail(row["detail"])


def update_rejection_reasons(lead_id: int, reasons: list[str]) -> bool:
    """Edit the reason list on a lead's most recent 'rejected' activity row,
    preserving its notes — in place, no new activity entry or timestamp
    change. Lets old rejections (logged before reason-capture existed, or
    logged with the wrong reason) be corrected/expanded from the analytics page."""
    cleaned, seen = [], set()
    for r in reasons:
        r = (r or "").strip()
        if r and r not in seen:
            cleaned.append(r); seen.add(r)
    if not cleaned:
        return False
    row_id, current = _rejection_row(lead_id)
    if row_id is None:
        return False
    with get_conn() as conn:
        conn.execute("UPDATE lead_activity SET detail = ? WHERE id = ?",
                     (json.dumps({"reasons": cleaned, "notes": current["notes"]}), row_id))
    return True


def update_rejection_notes(lead_id: int, notes: str) -> bool:
    """Edit the free-text notes on a lead's most recent 'rejected' activity
    row, preserving its reasons — in place, no new activity entry or
    timestamp change."""
    row_id, current = _rejection_row(lead_id)
    if row_id is None:
        return False
    with get_conn() as conn:
        conn.execute("UPDATE lead_activity SET detail = ? WHERE id = ?",
                     (json.dumps({"reasons": current["reasons"], "notes": (notes or "").strip()}), row_id))
    return True


def weekly_conversion_trend() -> list[dict]:
    """Per saved weekly period (sales_reports rows, chronological — 'the first
    week to now and so on'), the funnel breakdown for just that window's
    activity. Powers the analytics page's outcomes-over-time chart."""
    periods = sorted(list_sales_reports(), key=lambda p: p["period_start"])
    return [
        {"period_start": p["period_start"], "period_end": p["period_end"],
         **period_funnel_stats(p["period_start"], p["period_end"])}
        for p in periods
    ]


def list_sales_reports() -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM sales_reports ORDER BY period_start DESC, id DESC"
        ).fetchall()
    return [dict(r) for r in rows]


def get_sales_report(report_id: int) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM sales_reports WHERE id = ?", (report_id,)
        ).fetchone()
    return dict(row) if row else None


def create_sales_report(period_start: str, period_end: str, report_data: str = "{}", notes: str = "") -> dict:
    with get_conn() as conn:
        cur = conn.execute(
            """INSERT INTO sales_reports (period_start, period_end, report_data, notes)
               VALUES (?, ?, ?, ?)""",
            (period_start, period_end, report_data, notes or ""),
        )
        row = conn.execute(
            "SELECT * FROM sales_reports WHERE id = ?", (cur.lastrowid,)
        ).fetchone()
    return dict(row)


def update_sales_report(report_id: int, data: dict) -> Optional[dict]:
    allowed = {"period_start", "period_end", "report_data", "notes"}
    updates = {k: v for k, v in data.items() if k in allowed and v is not None}
    if not updates:
        return None
    updates["updated_at"] = datetime.now().isoformat()
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    with get_conn() as conn:
        conn.execute(
            f"UPDATE sales_reports SET {set_clause} WHERE id = ?",
            [*updates.values(), report_id],
        )
        row = conn.execute(
            "SELECT * FROM sales_reports WHERE id = ?", (report_id,)
        ).fetchone()
    return dict(row) if row else None


def delete_sales_report(report_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute(
            "DELETE FROM sales_reports WHERE id = ?", (report_id,)
        )
    return cur.rowcount > 0


# ─── SYNC LOG ─────────────────────────────────────────────────

def add_sync_log(total: int, imported: int, skipped: int, no_phone: int,
                 status: str = "ok", error_msg: Optional[str] = None) -> dict:
    with get_conn() as conn:
        cur = conn.execute(
            """INSERT INTO sync_log (posts_total, posts_imported, posts_skipped, posts_no_phone, status, error_msg)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (total, imported, skipped, no_phone, status, error_msg),
        )
        row = conn.execute("SELECT * FROM sync_log WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


def get_last_sync() -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM sync_log ORDER BY id DESC LIMIT 1").fetchone()
    return dict(row) if row else None


# ─── USERS / AUTH (Daily SOP Tracker) ─────────────────────────

def count_users() -> int:
    with get_conn() as conn:
        return conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]


def get_user_by_username(username: str) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
    return dict(row) if row else None


def get_user_by_id(user_id: int) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return dict(row) if row else None


def list_users() -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, username, display_name, role, active, must_change_pw, created_at FROM users ORDER BY id"
        ).fetchall()
    return [dict(r) for r in rows]


def create_user(username: str, display_name: str, password_hash: str,
                role: str = "sales", must_change_pw: bool = False) -> dict:
    with get_conn() as conn:
        cur = conn.execute(
            """INSERT INTO users (username, display_name, password_hash, role, must_change_pw)
               VALUES (?, ?, ?, ?, ?)""",
            (username, display_name, password_hash, role, int(must_change_pw)),
        )
        row = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


def update_user(user_id: int, data: dict) -> Optional[dict]:
    allowed = {"display_name", "role", "active", "password_hash", "must_change_pw"}
    updates = {k: v for k, v in data.items() if k in allowed and v is not None}
    if not updates:
        return get_user_by_id(user_id)
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    with get_conn() as conn:
        conn.execute(f"UPDATE users SET {set_clause} WHERE id = ?", [*updates.values(), user_id])
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return dict(row) if row else None


# ─── LEAD STATES + ACTIVITY (Daily SOP Tracker) ───────────────

def _insert_activity(conn, lead_id: int, action: str, *, lead_state_id=None,
                     condition=None, tag=None, contact_node_id=None, user_id=None,
                     detail=None, created_at=None, event_date=None):
    # created_at = real logged time (history). event_date = day it pertains to (kanban).
    cols = ["lead_id", "lead_state_id", "action", "condition", "tag",
            "contact_node_id", "user_id", "detail", "event_date"]
    vals = [lead_id, lead_state_id, action, condition, tag,
            contact_node_id, user_id, detail, event_date]
    if created_at:
        cols.append("created_at"); vals.append(created_at)
    placeholders = ", ".join("?" for _ in cols)
    conn.execute(f"INSERT INTO lead_activity ({', '.join(cols)}) VALUES ({placeholders})", vals)


def add_lead_state(lead_id: int, condition: str, tag: str, *, user_id=None,
                   contact_node_id=None, fu_datetime=None, gmeet_datetime=None,
                   note=None, advance_stage: Optional[str] = None,
                   at_date: Optional[str] = None,
                   log_action: str = "add_state", log_detail: Optional[str] = None) -> dict:
    """Add/refresh a state on a lead + write the activity row (+ optional monotonic
    stage advance), in one transaction. Each tag exists at most ONCE per lead (active).
    `at_date` (YYYY-MM-DD) back-dates the activity to a specific day (for weekly recap)."""
    now = datetime.now().isoformat()
    _today = datetime.now().strftime("%Y-%m-%d")
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")   # real logged time (history)
    evd = at_date or _today                              # day it pertains to (kanban)
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT * FROM lead_states WHERE lead_id = ? AND tag = ? AND is_active = 1 LIMIT 1",
            (lead_id, tag),
        ).fetchone()
        if existing:
            state_id = existing["id"]
            if fu_datetime or gmeet_datetime or note:
                conn.execute(
                    """UPDATE lead_states SET
                         fu_datetime = COALESCE(?, fu_datetime),
                         gmeet_datetime = COALESCE(?, gmeet_datetime),
                         note = COALESCE(?, note),
                         updated_at = ? WHERE id = ?""",
                    (fu_datetime, gmeet_datetime, note, now, state_id),
                )
        else:
            cur = conn.execute(
                """INSERT INTO lead_states
                   (lead_id, condition, tag, contact_node_id, user_id, fu_datetime, gmeet_datetime, note, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (lead_id, condition, tag, contact_node_id, user_id, fu_datetime, gmeet_datetime, note, ts, ts),
            )
            state_id = cur.lastrowid
        # Always log the interaction event (drives the daily kanban placement).
        _insert_activity(conn, lead_id, log_action, lead_state_id=state_id, condition=condition,
                         tag=tag, contact_node_id=contact_node_id, user_id=user_id,
                         detail=log_detail if log_detail is not None else note, created_at=ts, event_date=evd)
        # Logging any reply implies the lead has responded -> auto-drop the 'No Reply' tag.
        if condition in ("reply_standard", "reply_prev_year") and tag != "no_reply":
            nr = conn.execute(
                "SELECT id FROM lead_states WHERE lead_id = ? AND tag = 'no_reply' AND is_active = 1",
                (lead_id,),
            ).fetchone()
            if nr:
                conn.execute("UPDATE lead_states SET is_active = 0, updated_at = ? WHERE id = ?", (now, nr["id"]))
                _insert_activity(conn, lead_id, "remove_state", lead_state_id=nr["id"], tag="no_reply",
                                 user_id=user_id, detail="auto: reply logged", created_at=ts, event_date=evd)
        if advance_stage:
            conn.execute("UPDATE leads SET pipeline_stage = ?, updated_at = ? WHERE id = ?",
                         (advance_stage, now, lead_id))
            _insert_activity(conn, lead_id, "stage_advance", user_id=user_id, detail=advance_stage, created_at=ts, event_date=evd)
        row = conn.execute("SELECT * FROM lead_states WHERE id = ?", (state_id,)).fetchone()
    return dict(row)


def list_lead_states(lead_id: int, active_only: bool = True) -> list[dict]:
    q = "SELECT * FROM lead_states WHERE lead_id = ?"
    if active_only:
        q += " AND is_active = 1"
    q += " ORDER BY created_at DESC, id DESC"
    with get_conn() as conn:
        rows = conn.execute(q, (lead_id,)).fetchall()
    return [dict(r) for r in rows]


def get_lead_state(state_id: int) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM lead_states WHERE id = ?", (state_id,)).fetchone()
    return dict(row) if row else None


def update_lead_state(state_id: int, data: dict, *, user_id=None) -> Optional[dict]:
    allowed = {"fu_datetime", "gmeet_datetime", "note"}
    updates = {k: v for k, v in data.items() if k in allowed and v is not None}
    if not updates:
        return get_lead_state(state_id)
    updates["updated_at"] = datetime.now().isoformat()
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    with get_conn() as conn:
        conn.execute(f"UPDATE lead_states SET {set_clause} WHERE id = ?", [*updates.values(), state_id])
        row = conn.execute("SELECT * FROM lead_states WHERE id = ?", (state_id,)).fetchone()
        if row:
            action = "set_gmeet" if "gmeet_datetime" in updates else ("set_fu" if "fu_datetime" in updates else "edit_state")
            _insert_activity(conn, row["lead_id"], action, lead_state_id=state_id,
                             tag=row["tag"], user_id=user_id)
    return dict(row) if row else None


def remove_lead_state(state_id: int, *, user_id=None) -> bool:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM lead_states WHERE id = ?", (state_id,)).fetchone()
        if not row:
            return False
        conn.execute("UPDATE lead_states SET is_active = 0, updated_at = ? WHERE id = ?",
                     (datetime.now().isoformat(), state_id))
        _insert_activity(conn, row["lead_id"], "remove_state", lead_state_id=state_id,
                         tag=row["tag"], user_id=user_id)
    return True


def daily_kanban(start_date: str, end_date: str) -> list[dict]:
    """Per-day kanban (newest day first) from the activity log for a period.
    Placement carries forward: only column-DEFINING tags move a lead between columns;
    annotation tags (Send PDF, etc.) keep the card where it is. For an ongoing period
    (end >= today) every calendar day start..today is shown (even empty) so the whole
    week can be recapped; a fully-past period shows only days that had activity."""
    from datetime import date as _date, timedelta as _td
    # Use Python local date (WIB = server tz) instead of SQLite date('now') (UTC).
    # The server runs in Asia/Jakarta (UTC+7); SQLite's date('now') returns UTC
    # which is 7 hours behind. Between 00:00-06:59 WIB (17:00-23:59 UTC prev day),
    # the kanban would miss today's column entirely.
    today = datetime.now().strftime("%Y-%m-%d")
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT COALESCE(a.event_date, date(a.created_at)) AS day, a.lead_id, a.tag,
                      l.event_title, l.event_organizer
               FROM lead_activity a JOIN leads l ON l.id = a.lead_id
               WHERE a.tag IS NOT NULL AND a.action IN ('add_state', 'classify', 'move', 'add_to_board')
                 AND COALESCE(a.event_date, date(a.created_at)) BETWEEN ? AND ?
               ORDER BY a.id ASC""",
            (start_date, end_date),
        ).fetchall()

    # Daily placement: LAST-WRITE-WINS. When a user drags a lead to a column,
    # it appears there — no hierarchy override. This makes the daily view the
    # movable working surface. (running_col = the last column-defining tag seen.)
    # Weekly rollup uses week_tags + furthest_column (hierarchy) — see below.
    running_col: dict = {}    # lead_id -> current column (last-write-wins, for daily)
    week_tags: dict = {}      # lead_id -> set of ALL column-defining tags (for weekly hierarchy)
    placement: dict = {}      # (day, lead_id) -> column (last-write-wins)
    touched: dict = {}        # day -> {lead_id: info}
    for r in rows:
        day, lead = r["day"], r["lead_id"]
        if r["tag"] in constants.TAG_COLUMN:
            running_col[lead] = constants.TAG_COLUMN[r["tag"]]
            week_tags.setdefault(lead, set()).add(r["tag"])
        placement[(day, lead)] = running_col.get(lead, "approached")
        touched.setdefault(day, {})[lead] = {
            "id": lead, "title": r["event_title"], "organizer": r["event_organizer"],
            "last_tag": r["tag"],   # most recent tag input that day (for hover tooltip)
        }

    # Attach each lead's active-state tags (latest first) + scheduled FU/GMeet datetimes.
    # -- Inject scheduled FU / GMeet into kanban days -------------
    # Leads with active fu_datetime or gmeet_datetime in the period
    # automatically appear on their scheduled day even when no
    # activity row exists for that day yet.
    with get_conn() as conn:
        scheduled_rows = conn.execute(
            """SELECT ls.lead_id, ls.tag, ls.fu_datetime, ls.gmeet_datetime,
                      l.event_title, l.event_organizer
               FROM lead_states ls JOIN leads l ON l.id = ls.lead_id
               WHERE ls.is_active = 1
                 AND (date(ls.fu_datetime)  BETWEEN ? AND ?
                      OR date(ls.gmeet_datetime) BETWEEN ? AND ?)
            """,
            (start_date, end_date, start_date, end_date),
        ).fetchall()

    for r in scheduled_rows:
        fu_day = r["fu_datetime"][:10] if r["fu_datetime"] else None
        gmeet_day = r["gmeet_datetime"][:10] if r["gmeet_datetime"] else None
        for day, col_key in ((fu_day, "follow_up"), (gmeet_day, "gmeet")):
            if day and r["lead_id"] not in touched.get(day, {}):
                col = constants.TAG_COLUMN.get(r["tag"], col_key)
                touched.setdefault(day, {})[r["lead_id"]] = {
                    "id": r["lead_id"], "title": r["event_title"],
                    "organizer": r["event_organizer"], "last_tag": None,
                }
                placement[(day, r["lead_id"])] = col
    lead_ids = {lead for members in touched.values() for lead in members}
    dt_map: dict = {}
    state_tags: dict = {}   # lead_id -> [tags, latest first]
    if lead_ids:
        ph = ",".join("?" for _ in lead_ids)
        with get_conn() as conn:
            for r in conn.execute(
                f"""SELECT lead_id, tag, fu_datetime, gmeet_datetime FROM lead_states
                    WHERE is_active = 1 AND lead_id IN ({ph})
                    ORDER BY created_at DESC, id DESC""",
                list(lead_ids),
            ).fetchall():
                state_tags.setdefault(r["lead_id"], []).append(r["tag"])
                slot = dt_map.setdefault(r["lead_id"], {"fu": None, "gmeet": None})
                if r["fu_datetime"] and not slot["fu"]:
                    slot["fu"] = r["fu_datetime"]
                if r["gmeet_datetime"] and not slot["gmeet"]:
                    slot["gmeet"] = r["gmeet_datetime"]
        for members in touched.values():
            for lead, info in members.items():
                info["fu"] = dt_map.get(lead, {}).get("fu")
                info["gmeet"] = dt_map.get(lead, {}).get("gmeet")
                info["tags"] = state_tags.get(lead, [])

    show_days = set(touched.keys())
    if end_date >= today:                       # ongoing period -> fill in every day up to today
        d, last = _date.fromisoformat(start_date), _date.fromisoformat(min(end_date, today))
        while d <= last:
            show_days.add(d.isoformat()); d += _td(days=1)

    out = []
    for day in sorted(show_days, reverse=True):
        cols = {c: [] for c in constants.DAILY_COLUMNS}
        for lead, info in touched.get(day, {}).items():
            cols[placement[(day, lead)]].append(info)
        out.append({"date": day, "total": len(touched.get(day, {})), "columns": cols})

    # Weekly roll-up: each lead once, in its FINAL column for the period (auto, read-only).
    seen: dict = {}
    for members in touched.values():
        for lead, info in members.items():
            seen[lead] = info
    # Weekly roll-up: each lead once, in its HIGHEST-rank column for the period
    # (hierarchical: fu < ghosted < next_year < gmeet < rejected < Deal).
    # This is the AUTO summary — read-only, derives from all tags accumulated
    # during the week. Daily columns remain movable (last-write-wins).
    week_cols = {c: [] for c in constants.DAILY_COLUMNS}
    for lead, info in seen.items():
        week_cols[constants.furthest_column(week_tags.get(lead, set()))].append(info)
    week = {"total": len(seen), "columns": week_cols}

    return {"days": out, "week": week}


def remove_lead_from_day(lead_id: int, day: str) -> int:
    """Remove a lead from a day's kanban (mistake / wrong lead). Undoes everything
    logged for that lead ON that date: deletes the day's activity rows and deactivates
    any states created that date. Other days' history is untouched."""
    with get_conn() as conn:
        cur = conn.execute(
            "DELETE FROM lead_activity WHERE lead_id = ? AND COALESCE(event_date, date(created_at)) = ?",
            (lead_id, day),
        )
        # Deactivate any states no longer backed by remaining activity for this lead.
        conn.execute(
            """UPDATE lead_states SET is_active = 0
               WHERE lead_id = ? AND is_active = 1
                 AND id NOT IN (SELECT lead_state_id FROM lead_activity
                                WHERE lead_id = ? AND lead_state_id IS NOT NULL)""",
            (lead_id, lead_id),
        )
        # If no activity rows were deleted, this lead was auto-injected
        # from a scheduled FU or GMeet datetime. Clear the matching
        # datetime so it does not reappear on the next kanban refresh.
        if cur.rowcount == 0:
            conn.execute(
                """UPDATE lead_states
                   SET fu_datetime = CASE WHEN date(fu_datetime) = ? THEN NULL ELSE fu_datetime END,
                       gmeet_datetime = CASE WHEN date(gmeet_datetime) = ? THEN NULL ELSE gmeet_datetime END,
                       updated_at = datetime('now')
                   WHERE lead_id = ? AND is_active = 1""",
                (day, day, lead_id),
            )
        # Cascade: also clear any future scheduled FU/GMeet dates for
        # this lead so it does not reappear on subsequent kanban days.
        conn.execute(
            """UPDATE lead_states
               SET fu_datetime = CASE WHEN date(fu_datetime) > ? THEN NULL ELSE fu_datetime END,
                   gmeet_datetime = CASE WHEN date(gmeet_datetime) > ? THEN NULL ELSE gmeet_datetime END,
                   updated_at = datetime('now')
               WHERE lead_id = ? AND is_active = 1""",
            (day, day, lead_id),
        )
    return cur.rowcount


def classify_terminal(lead_id: int, column: str, user_id: Optional[int] = None,
                      at_date: Optional[str] = None, log_action: str = "classify",
                      log_detail: Optional[str] = None) -> Optional[str]:
    """Drag to a terminal column (ghosted/deal): set the pipeline stage + log activity."""
    stage = constants.COLUMN_STAGE.get(column)
    if not stage:
        return None
    now = datetime.now().isoformat()
    _today = datetime.now().strftime("%Y-%m-%d")
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")   # real logged time
    evd = at_date or _today                              # day it pertains to (kanban)
    with get_conn() as conn:
        conn.execute("UPDATE leads SET pipeline_stage = ?, updated_at = ? WHERE id = ?", (stage, now, lead_id))
        _insert_activity(conn, lead_id, log_action, tag=column, user_id=user_id,
                         detail=log_detail if log_detail is not None else stage, created_at=ts, event_date=evd)
    return stage


def list_lead_activity(lead_id: Optional[int] = None, date: Optional[str] = None,
                       user_id: Optional[int] = None, limit: int = 500) -> list[dict]:
    clauses, params = [], []
    if lead_id is not None:
        clauses.append("a.lead_id = ?"); params.append(lead_id)
    if date:
        clauses.append("date(a.created_at) = ?"); params.append(date)
    if user_id is not None:
        clauses.append("a.user_id = ?"); params.append(user_id)
    where = "WHERE " + " AND ".join(clauses) if clauses else ""
    # ORDER BY id = true insertion order (robust against mixed timestamp formats)
    sql = f"""SELECT a.*, l.event_title, l.event_organizer, u.display_name AS user_name
              FROM lead_activity a
              LEFT JOIN leads l ON l.id = a.lead_id
              LEFT JOIN users u ON u.id = a.user_id
              {where} ORDER BY a.id DESC LIMIT ?"""
    params.append(limit)
    with get_conn() as conn:
        rows = conn.execute(sql, params).fetchall()
    return [dict(r) for r in rows]


# ─── SOP Internal / Client FAQ — Knowledge base CRUD ──────────
# Folders/articles/steps are shared by both audiences (see 9.SOPinternalnFAQ.md);
# 'internal' (auth-gated) and 'client' (public /api/faq) are just different filters
# over the same tables/service functions.

def _slugify(text: str) -> str:
    import re
    s = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return s or "article"


def _unique_slug(base: str, table: str = "sop_articles", exclude_id: Optional[int] = None) -> str:
    # `table` is always one of our own two constants below, never request input — safe to interpolate.
    with get_conn() as conn:
        slug = base
        i = 2
        while True:
            q = f"SELECT id FROM {table} WHERE slug = ?"
            params: list = [slug]
            if exclude_id is not None:
                q += " AND id != ?"
                params.append(exclude_id)
            if not conn.execute(q, params).fetchone():
                return slug
            slug = f"{base}-{i}"
            i += 1


def get_sop_folder(folder_id: int) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM sop_folders WHERE id = ?", (folder_id,)).fetchone()
    return dict(row) if row else None


def get_sop_folder_by_slug(slug: str) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM sop_folders WHERE slug = ?", (slug,)).fetchone()
    return dict(row) if row else None


def list_sop_folders(audience: str) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM sop_folders WHERE audience = ? ORDER BY order_index, id",
            (audience,),
        ).fetchall()
    return [dict(r) for r in rows]


def create_sop_folder(audience: str, name: str, parent_id: Optional[int] = None) -> dict:
    slug = _unique_slug(_slugify(name), table="sop_folders")
    with get_conn() as conn:
        n = conn.execute(
            "SELECT COALESCE(MAX(order_index), -1) + 1 AS n FROM sop_folders WHERE audience = ? AND parent_id IS ?",
            (audience, parent_id),
        ).fetchone()["n"]
        cur = conn.execute(
            "INSERT INTO sop_folders (audience, name, slug, parent_id, order_index) VALUES (?, ?, ?, ?, ?)",
            (audience, name, slug, parent_id, n),
        )
        row = conn.execute("SELECT * FROM sop_folders WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


def update_sop_folder(folder_id: int, data: dict) -> Optional[dict]:
    allowed = {"name", "parent_id", "order_index"}
    updates = {k: v for k, v in data.items() if k in allowed}
    if not updates:
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM sop_folders WHERE id = ?", (folder_id,)).fetchone()
        return dict(row) if row else None
    sets = ", ".join(f"{k} = ?" for k in updates)
    with get_conn() as conn:
        conn.execute(f"UPDATE sop_folders SET {sets} WHERE id = ?", list(updates.values()) + [folder_id])
        row = conn.execute("SELECT * FROM sop_folders WHERE id = ?", (folder_id,)).fetchone()
    return dict(row) if row else None


def delete_sop_folder(folder_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM sop_folders WHERE id = ?", (folder_id,))
    return cur.rowcount > 0


def list_sop_articles(folder_id: Optional[int] = None, audience: Optional[str] = None,
                      published_only: bool = False) -> list[dict]:
    clauses, params = [], []
    if folder_id is not None:
        clauses.append("folder_id = ?"); params.append(folder_id)
    if audience:
        clauses.append("audience = ?"); params.append(audience)
    if published_only:
        clauses.append("is_published = 1")
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with get_conn() as conn:
        rows = conn.execute(
            f"""SELECT id, folder_id, audience, title, slug, summary, is_published, order_index,
                       created_at, updated_at
                FROM sop_articles {where} ORDER BY order_index, id""",
            params,
        ).fetchall()
    return [dict(r) for r in rows]


def _build_step_tree(flat: list[dict]) -> list[dict]:
    by_parent: dict = {}
    for s in flat:
        by_parent.setdefault(s["parent_id"], []).append(s)

    def attach(node: dict) -> dict:
        node = dict(node)
        node["children"] = [attach(c) for c in by_parent.get(node["id"], [])]
        return node

    return [attach(s) for s in by_parent.get(None, [])]


def list_sop_steps(article_id: int) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM sop_steps WHERE article_id = ? ORDER BY order_index, id",
            (article_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def get_sop_article(article_id: int) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM sop_articles WHERE id = ?", (article_id,)).fetchone()
    if not row:
        return None
    article = dict(row)
    article["steps"] = _build_step_tree(list_sop_steps(article_id))
    return article


def get_sop_article_by_slug(slug: str, audience: Optional[str] = None,
                            published_only: bool = False) -> Optional[dict]:
    clauses, params = ["slug = ?"], [slug]
    if audience:
        clauses.append("audience = ?"); params.append(audience)
    if published_only:
        clauses.append("is_published = 1")
    with get_conn() as conn:
        row = conn.execute(
            f"SELECT * FROM sop_articles WHERE {' AND '.join(clauses)}", params
        ).fetchone()
    if not row:
        return None
    article = dict(row)
    article["steps"] = _build_step_tree(list_sop_steps(article["id"]))
    return article


def create_sop_article(data: dict) -> dict:
    slug = _unique_slug(_slugify(data["title"]))
    with get_conn() as conn:
        n = conn.execute(
            "SELECT COALESCE(MAX(order_index), -1) + 1 AS n FROM sop_articles WHERE folder_id = ?",
            (data["folder_id"],),
        ).fetchone()["n"]
        cur = conn.execute(
            """INSERT INTO sop_articles (folder_id, audience, title, slug, summary, created_by, order_index)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (data["folder_id"], data["audience"], data["title"], slug,
             data.get("summary"), data.get("created_by"), n),
        )
        row = conn.execute("SELECT * FROM sop_articles WHERE id = ?", (cur.lastrowid,)).fetchone()
    article = dict(row)
    article["steps"] = []
    return article


def update_sop_article(article_id: int, data: dict) -> Optional[dict]:
    allowed = {"title", "summary", "folder_id", "is_published", "order_index", "slug"}
    updates = {k: v for k, v in data.items() if k in allowed}
    if "slug" in updates:
        updates["slug"] = _unique_slug(_slugify(updates["slug"]), exclude_id=article_id)
    if "is_published" in updates:
        updates["is_published"] = int(bool(updates["is_published"]))
    if updates:
        updates["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        sets = ", ".join(f"{k} = ?" for k in updates)
        with get_conn() as conn:
            conn.execute(f"UPDATE sop_articles SET {sets} WHERE id = ?", list(updates.values()) + [article_id])
    return get_sop_article(article_id)


def delete_sop_article(article_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM sop_articles WHERE id = ?", (article_id,))
    return cur.rowcount > 0


def create_sop_step(article_id: int, parent_id: Optional[int], title: str, description_html: str = "") -> dict:
    with get_conn() as conn:
        n = conn.execute(
            "SELECT COALESCE(MAX(order_index), -1) + 1 AS n FROM sop_steps WHERE article_id = ? AND parent_id IS ?",
            (article_id, parent_id),
        ).fetchone()["n"]
        cur = conn.execute(
            """INSERT INTO sop_steps (article_id, parent_id, order_index, title, description_html)
               VALUES (?, ?, ?, ?, ?)""",
            (article_id, parent_id, n, title, description_html),
        )
        row = conn.execute("SELECT * FROM sop_steps WHERE id = ?", (cur.lastrowid,)).fetchone()
    step = dict(row)
    step["children"] = []
    return step


def update_sop_step(step_id: int, data: dict) -> Optional[dict]:
    allowed = {"title", "description_html", "order_index"}
    updates = {k: v for k, v in data.items() if k in allowed}
    if updates:
        updates["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        sets = ", ".join(f"{k} = ?" for k in updates)
        with get_conn() as conn:
            conn.execute(f"UPDATE sop_steps SET {sets} WHERE id = ?", list(updates.values()) + [step_id])
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM sop_steps WHERE id = ?", (step_id,)).fetchone()
    if not row:
        return None
    step = dict(row)
    step["children"] = _build_step_tree(
        [s for s in list_sop_steps(step["article_id"]) if s["parent_id"] == step_id]
    )
    return step


def delete_sop_step(step_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM sop_steps WHERE id = ?", (step_id,))
    return cur.rowcount > 0


def _reload_step(step_id: int) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM sop_steps WHERE id = ?", (step_id,)).fetchone()
    if not row:
        return None
    step = dict(row)
    step["children"] = _build_step_tree(
        [s for s in list_sop_steps(step["article_id"]) if s["parent_id"] == step_id]
    )
    return step


def outdent_sop_step(step_id: int) -> Optional[dict]:
    """Promote a step one level up: it becomes a top-level-relative sibling of its
    current parent, inserted right after that parent (not just appended at the end —
    matches how outliners like Notion/Workflowy behave). No-op (returns None) if the
    step is already top-level. Can never create a cycle: moving toward the root."""
    with get_conn() as conn:
        step = conn.execute("SELECT * FROM sop_steps WHERE id = ?", (step_id,)).fetchone()
        if not step or step["parent_id"] is None:
            return None
        parent = conn.execute("SELECT * FROM sop_steps WHERE id = ?", (step["parent_id"],)).fetchone()
        new_parent_id = parent["parent_id"]
        insert_after = parent["order_index"]
        conn.execute(
            "UPDATE sop_steps SET order_index = order_index + 1 "
            "WHERE article_id = ? AND parent_id IS ? AND order_index > ?",
            (step["article_id"], new_parent_id, insert_after),
        )
        conn.execute(
            "UPDATE sop_steps SET parent_id = ?, order_index = ?, updated_at = datetime('now') WHERE id = ?",
            (new_parent_id, insert_after + 1, step_id),
        )
    return _reload_step(step_id)


def indent_sop_step(step_id: int) -> Optional[dict]:
    """Demote a step one level down: it becomes the last child of its immediately
    preceding sibling. No-op (returns None) if there's no preceding sibling. Can
    never create a cycle: siblings can't be each other's descendants."""
    with get_conn() as conn:
        step = conn.execute("SELECT * FROM sop_steps WHERE id = ?", (step_id,)).fetchone()
        if not step:
            return None
        siblings = conn.execute(
            "SELECT * FROM sop_steps WHERE article_id = ? AND parent_id IS ? ORDER BY order_index, id",
            (step["article_id"], step["parent_id"]),
        ).fetchall()
        idx = next((i for i, s in enumerate(siblings) if s["id"] == step_id), None)
        if idx is None or idx == 0:
            return None
        new_parent = siblings[idx - 1]
        n = conn.execute(
            "SELECT COALESCE(MAX(order_index), -1) + 1 AS n FROM sop_steps WHERE article_id = ? AND parent_id = ?",
            (step["article_id"], new_parent["id"]),
        ).fetchone()["n"]
        conn.execute(
            "UPDATE sop_steps SET parent_id = ?, order_index = ?, updated_at = datetime('now') WHERE id = ?",
            (new_parent["id"], n, step_id),
        )
    return _reload_step(step_id)
