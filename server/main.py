"""
FastAPI Backend for CRM Chat (Vite + React frontend)
Wraps existing db.py, llm_service.py, wa_client.py, sync_service.py
"""

import json
import os
import sys
from datetime import datetime, timedelta
from typing import Optional

from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"))

# Add parent directory to path so we can import sibling modules
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from db import (
    init_db, get_lead, update_lead, list_chats, add_chat,
    list_leads, list_templates, list_contact_nodes, add_contact_node,
    get_last_sync, get_lead_by_internal_id, map_internal_id,
    create_lead,
)
from seed_templates import seed_templates
from wa_client import get_wa_status, poll_incoming, phone_matches, send_wa_message
from llm_service import generate_reply
from sync_service import sync_scraper_to_crm

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# ── App ─────────────────────────────────────────────────────

app = FastAPI(title="CRM Chat API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:8601"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("startup")
def startup():
    init_db()
    seed_templates()

# ── Models ──────────────────────────────────────────────────

class LeadUpdate(BaseModel):
    event_title: Optional[str] = None
    event_organizer: Optional[str] = None
    current_phone: Optional[str] = None
    current_name: Optional[str] = None
    pipeline_stage: Optional[str] = None
    notes: Optional[str] = None
    location: Optional[str] = None
    timeline_str: Optional[str] = None

class LeadCreate(BaseModel):
    event_title: str
    event_organizer: Optional[str] = ""
    current_phone: Optional[str] = None
    current_name: Optional[str] = None
    location: Optional[str] = None
    notes: Optional[str] = None

class SendDraftPayload(BaseModel):
    message: str
    is_llm_generated: bool = False
    template_id: Optional[str] = None

class ContactNodePayload(BaseModel):
    phone: str
    name: Optional[str] = None
    role: Optional[str] = None
    year: Optional[int] = None
    is_first_hand: bool = False
    parent_id: Optional[int] = None
    notes: Optional[str] = None

class GeneratePayload(BaseModel):
    template_id: int
    lead_id: int
    chat_history: list[dict] = []

class MarkReadPayload(BaseModel):
    lead_id: int
    last_chat_id: int

# ── Helpers ─────────────────────────────────────────────────

ACTIVE_STAGES = {"LEAD", "FIRST_CONTACT", "CONTACT_HUNT", "NEGOTIATION",
                 "PORTFOLIO_SENT", "MEETING_SETUP"}

# In-memory pending reply tracking (for Layer 3 auto-learn)
# { phone: {"lead_id": ..., "until": datetime} }
_pending_replies = {}

def register_pending(phone: str, lead_id: int):
    """Register outgoing message — expect reply within 5 minutes."""
    _pending_replies[phone] = {
        "lead_id": lead_id,
        "until": datetime.now() + timedelta(minutes=5),
    }
    # Keep only last 20
    if len(_pending_replies) > 20:
        oldest = min(_pending_replies.items(), key=lambda x: x[1]["until"])[0]
        del _pending_replies[oldest]

def get_active_pending() -> dict:
    """Return pending replies that haven't expired."""
    now = datetime.now()
    active = {}
    for phone, entry in _pending_replies.items():
        if entry["until"] > now:
            active[phone] = entry
    # Clean expired
    _pending_replies.clear()
    _pending_replies.update(active)
    return active

def lead_to_dict(row) -> dict:
    return dict(row) if row else {}

def _filter_leads(leads, tab, search):
    if search:
        s = search.lower()
        leads = [l for l in leads if (
            (l.get("event_title") or "").lower().find(s) > -1 or
            (l.get("event_organizer") or "").lower().find(s) > -1 or
            (l.get("current_phone") or "").lower().find(s) > -1
        )]
    if tab == "unread":
        # unread = leads with last chat that is incoming & not yet replied
        pass  # handled differently below
    elif tab == "needs_reply":
        leads = [l for l in leads if l["pipeline_stage"] in ACTIVE_STAGES]
    elif tab == "active":
        leads = [l for l in leads if l["pipeline_stage"] in ACTIVE_STAGES]
    return leads

# ── REST Endpoints ──────────────────────────────────────────

@app.post("/api/leads/create")
def create_lead_manual(data: LeadCreate):
    lead = create_lead({
        "event_title": data.event_title,
        "event_organizer": data.event_organizer or "",
        "current_phone": data.current_phone,
        "current_name": data.current_name,
        "location": data.location,
        "notes": data.notes,
    })
    return lead


@app.get("/api/leads")
def get_leads(tab: str = "all", search: str = "", page: int = 1, per_page: int = 25):
    raw = list_leads(order_by="COALESCE(last_contact, created_at) DESC", limit=9999)

    # Build last-chat map in ONE query
    import sqlite3
    db_path = os.path.join(os.path.dirname(os.path.dirname(__file__)),
                           os.getenv("CRM_DB_PATH", "crm.db"))
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    lead_ids = [l["id"] for l in raw]
    last_chats = {}
    unread_counts = {}
    if lead_ids:
        placeholders = ",".join("?" for _ in lead_ids)
        rows = conn.execute(f"""
            SELECT lc.* FROM lead_chats lc
            INNER JOIN (
                SELECT lead_id, MAX(id) as max_id FROM lead_chats
                WHERE lead_id IN ({placeholders})
                GROUP BY lead_id
            ) latest ON lc.id = latest.max_id
        """, lead_ids).fetchall()
        last_chats = {r["lead_id"]: dict(r) for r in rows}

        # Count unread: leads where last chat is incoming
        unread_rows = conn.execute(f"""
            SELECT lead_id FROM lead_chats
            WHERE lead_id IN ({placeholders}) AND is_outgoing = 0
        """, lead_ids).fetchall()
        unread_ids = {r["lead_id"] for r in unread_rows}
        # Unread = last chat is incoming
        for r in rows:
            if not r["is_outgoing"]:
                unread_counts[r["lead_id"]] = 1
    conn.close()

    # Enrich leads
    enriched = []
    for l in raw:
        d = dict(l)
        lc = last_chats.get(d["id"])
        d["last_chat"] = lc
        d["unread"] = unread_counts.get(d["id"], 0)
        enriched.append(d)

    # Filter
    if search:
        s = search.lower()
        enriched = [l for l in enriched if (
            (l.get("event_title") or "").lower().find(s) > -1 or
            (l.get("event_organizer") or "").lower().find(s) > -1 or
            (l.get("current_phone") or "").lower().find(s) > -1
        )]

    status_tabs = {"todo", "follow_up", "next_year", "ghosted"}
    pipeline_tabs = {"lead", "first_contact", "contact_hunt", "negotiation",
                     "portfolio_sent", "meeting_setup", "deal", "rejected"}
    
    if tab == "unread":
        enriched = [l for l in enriched if l["unread"] > 0]
    elif tab == "next_year":
        enriched = [l for l in enriched if l["pipeline_stage"] == "NEXT_YEAR"]
    elif tab == "ghosted":
        enriched = [l for l in enriched if l["pipeline_stage"] == "GHOSTED"]
    elif tab in {"todo", "follow_up"}:
        enriched = [l for l in enriched if l["pipeline_stage"] == "TODO" or (tab == "follow_up" and l["pipeline_stage"] == "FOLLOW_UP")]
    elif tab and tab not in status_tabs and tab not in pipeline_tabs and tab != "all":
        enriched = [l for l in enriched if l["pipeline_stage"] == tab.upper()]

    # Pagination
    per_page = max(1, min(per_page, 9999))
    total = len(enriched)
    start = (page - 1) * per_page
    page_leads = enriched[start:start + per_page]

    return {"leads": page_leads, "total": total, "page": page, "per_page": per_page}


@app.get("/api/leads/{lead_id}")
def get_lead_detail(lead_id: int):
    lead = get_lead(lead_id)
    if not lead:
        raise HTTPException(404, "Lead not found")
    return lead


@app.post("/api/leads/{lead_id}")
def update_lead_detail(lead_id: int, data: LeadUpdate):
    updates = {k: v for k, v in data.model_dump().items() if v is not None}
    if not updates:
        raise HTTPException(400, "No fields to update")
    result = update_lead(lead_id, updates)
    if not result:
        raise HTTPException(404, "Lead not found")
    return result


@app.get("/api/leads/{lead_id}/chats")
def get_chats(lead_id: int, contact_phone: str = ""):
    return [dict(c) for c in list_chats(lead_id, contact_phone or None)]


@app.get("/api/leads/{lead_id}/contacts")
def get_contacts(lead_id: int):
    return [dict(n) for n in list_contact_nodes(lead_id)]


@app.post("/api/leads/{lead_id}/contacts")
def add_contact(lead_id: int, data: ContactNodePayload):
    result = add_contact_node(
        lead_id, data.phone,
        name=data.name, role=data.role,
        year=data.year, is_first_hand=data.is_first_hand,
        parent_id=data.parent_id, notes=data.notes,
    )
    return result


@app.post("/api/leads/mark-read")
def mark_read(data: MarkReadPayload):
    return {"ok": True}


@app.post("/api/leads/{lead_id}/send")
def send_message(lead_id: int, data: SendDraftPayload):
    lead = get_lead(lead_id)
    if not lead:
        raise HTTPException(404, "Lead not found")

    phone = lead.get("current_phone") or ""
    result = send_wa_message(phone, data.message)

    if result.get("success"):
        chat = add_chat(
            lead_id, data.message,
            is_outgoing=True, is_llm=data.is_llm_generated,
            sent_wa=True, template_id=data.template_id,
            contact_phone=phone,
        )
        update_lead(lead_id, {"last_contact": datetime.now().isoformat()})
        # Register pending reply expectation (Layer 3 auto-learn)
        register_pending(phone, lead_id)
        return dict(chat)
    else:
        raise HTTPException(500, result.get("error", "Send failed"))


@app.post("/api/leads/{lead_id}/draft")
def save_draft(lead_id: int, data: SendDraftPayload):
    lead = get_lead(lead_id)
    phone = (lead.get("current_phone") or "") if lead else ""
    chat = add_chat(
        lead_id, data.message,
        is_outgoing=True, is_llm=data.is_llm_generated,
        sent_wa=False, template_id=data.template_id,
        contact_phone=phone,
    )
    update_lead(lead_id, {"last_contact": datetime.now().isoformat()})
    return dict(chat)


@app.get("/api/templates")
def get_templates():
    return [dict(t) for t in list_templates()]


@app.post("/api/llm/generate")
def llm_generate(data: GeneratePayload):
    templates = list_templates()
    tpl = next((t for t in templates if t["id"] == data.template_id), None)
    if not tpl:
        raise HTTPException(404, "Template not found")

    lead = get_lead(data.lead_id)
    if not lead:
        raise HTTPException(404, "Lead not found")

    lead_ctx = {
        "event_title": lead.get("event_title", ""),
        "event_organizer": lead.get("event_organizer", ""),
        "current_name": lead.get("current_name", ""),
        "current_phone": lead.get("current_phone", ""),
        "pipeline_stage": lead.get("pipeline_stage", "LEAD"),
        "location": lead.get("location", ""),
        "timeline_str": lead.get("timeline_str", ""),
        "emails": lead.get("emails", ""),
        "contact_persons": lead.get("contact_persons", ""),
    }

    reply = generate_reply(
        template_message=tpl["message"],
        llm_context=tpl.get("llm_context", ""),
        lead_context=lead_ctx,
        chat_history=data.chat_history,
    )
    return {"reply": reply}


@app.post("/api/sync")
def trigger_sync():
    result = sync_scraper_to_crm()
    return result


@app.get("/api/sync/status")
def sync_status():
    last = get_last_sync()
    return dict(last) if last else None


@app.get("/api/wa/status")
def whatsapp_status():
    try:
        status = get_wa_status()
        return status
    except Exception:
        return {"state": "error", "message": "Failed to get status"}


@app.get("/api/wa/poll")
def poll_wa_incoming(since: int = 0):
    """Poll WhatsApp server for new incoming messages, match to leads, save to DB."""
    try:
        result = poll_incoming(since)
        if not result.get("messages"):
            return {"messages": [], "lastId": since}

        leads = list_leads(limit=9999)
        saved = []
        for msg in result["messages"]:
            phone = msg["phoneNumber"]
            matched_id = None
            for lead in leads:
                lp = lead.get("current_phone") or ""
                if lp and phone_matches(lp, phone):
                    matched_id = lead["id"]
                    break
            if not matched_id:
                mapped = get_lead_by_internal_id(phone)
                if mapped:
                    matched_id = mapped["id"]
            # Layer 3: pending reply → auto-learn new internal ID
            if not matched_id:
                pending = get_active_pending()
                if len(pending) == 1:
                    # Only ONE lead has pending reply → safe to auto-map
                    p_phone, p_entry = next(iter(pending.items()))
                    matched_id = p_entry["lead_id"]
                    map_internal_id(phone, matched_id, p_phone, "auto")
                    print(f"[CRM] Auto-mapped {phone} → lead {matched_id}")
                elif len(pending) > 1:
                    # Multiple pending → try exact phone match within pending
                    for p_phone, p_entry in pending.items():
                        if phone_matches(p_phone, phone):
                            matched_id = p_entry["lead_id"]
                            map_internal_id(phone, matched_id, p_phone, "auto")
                            print(f"[CRM] Auto-mapped {phone} → lead {matched_id}")
                            break
            # Layer 4: fallback to most recently contacted lead
            if not matched_id:
                active = [l for l in leads if l.get("last_contact")]
                if active:
                    active.sort(key=lambda l: l["last_contact"] or "", reverse=True)
                    matched_id = active[0]["id"]
                    # Learn mapping with the lead's current phone (preserves if already set)
                    lp = active[0].get("current_phone") or ""
                    map_internal_id(phone, matched_id, lp, "auto")
            if matched_id:
                # Use real phone from internal_id_map if this is a WA internal ID
                contact = phone
                import sqlite3 as _s
                _db = _s.connect(os.path.join(os.path.dirname(os.path.dirname(__file__)),
                                 os.getenv("CRM_DB_PATH", "crm.db")))
                _db.row_factory = _s.Row
                _row = _db.execute(
                    "SELECT lead_phone FROM internal_id_map WHERE internal_id = ? AND lead_phone != ''",
                    (phone,)
                ).fetchone()
                _db.close()
                if _row and _row["lead_phone"]:
                    contact = _row["lead_phone"]
                chat = add_chat(matched_id, msg["body"], is_outgoing=False, sent_wa=True,
                                contact_phone=contact)
                update_lead(matched_id, {"last_contact": datetime.now().isoformat()})
                saved.append({"lead_id": matched_id, "chat": dict(chat)})

        return {"messages": saved, "lastId": result.get("lastId", since)}
    except Exception:
        return {"messages": [], "lastId": since}


# ── WebSocket: Live incoming chat updates ────────────────────

class ConnectionManager:
    def __init__(self):
        self.active: list[WebSocket] = []

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.active.append(ws)

    def disconnect(self, ws: WebSocket):
        if ws in self.active:
            self.active.remove(ws)

    async def broadcast(self, data: dict):
        for ws in self.active:
            try:
                await ws.send_json(data)
            except Exception:
                self.active.remove(ws)

manager = ConnectionManager()

@app.websocket("/ws/incoming")
async def ws_incoming(ws: WebSocket):
    await manager.connect(ws)
    last_id = 0
    try:
        while True:
            import asyncio
            await asyncio.sleep(3)
            try:
                result = poll_incoming(last_id)
                if result.get("messages"):
                    for msg in result["messages"]:
                        # Try to match to a lead
                        leads = list_leads(limit=9999)
                        phone = msg["phoneNumber"]
                        matched = None
                        for lead in leads:
                            lp = lead.get("current_phone") or ""
                            if lp and phone_matches(lp, phone):
                                matched = lead
                                break
                        if not matched:
                            mapped = get_lead_by_internal_id(phone)
                            if mapped:
                                matched = mapped
                        if matched:
                            add_chat(matched["id"], msg["body"], is_outgoing=False, sent_wa=True)
                            await manager.broadcast({
                                "type": "incoming",
                                "lead_id": matched["id"],
                                "message": msg["body"],
                                "timestamp": datetime.now().isoformat(),
                            })
                last_id = result.get("lastId", last_id)
            except Exception:
                pass
    except WebSocketDisconnect:
        manager.disconnect(ws)


# ── Run ─────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn
    import socket
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("0.0.0.0", 8603))
    sock.close()
    uvicorn.run(app, host="0.0.0.0", port=8603)
