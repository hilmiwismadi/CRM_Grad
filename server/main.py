"""
FastAPI Backend for CRM Chat (Vite + React frontend)
Wraps existing db.py, llm_service.py, wa_client.py, sync_service.py
"""
import json, os, sys, sqlite3, shutil
from datetime import datetime, timedelta
from typing import Optional
from collections import deque
from pathlib import Path

from dotenv import load_dotenv
load_dotenv(os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"))
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from db import init_db, get_lead, get_leads_by_ids, get_leads_tooltip_data, search_lead_by_name, update_lead, list_chats, add_chat, list_leads, list_templates, update_template, create_template, list_contact_nodes, add_contact_node, get_last_sync, get_lead_by_internal_id, map_internal_id, create_lead
from seed_templates import seed_templates
from wa_client import get_wa_status, poll_incoming, phone_matches, send_wa_message
from llm_service import generate_reply
from sync_service import sync_scraper_to_crm
from db import DB_PATH, report_category_stats, count_total_leads, list_sales_reports, get_sales_report, create_sales_report, update_sales_report, delete_sales_report

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from contextlib import asynccontextmanager
from pydantic import BaseModel

# ── In-memory state ────────────────────────────────────────

_event_log: deque = deque(maxlen=200)
_pending_replies: dict = {}

ACTIVE_STAGES = {"LEAD", "FIRST_CONTACT", "CONTACT_HUNT", "NEGOTIATION", "PORTFOLIO_SENT", "MEETING_SETUP"}

def _log_event(source: str, msg: str):
    _event_log.append({"source": source, "message": msg, "timestamp": datetime.now().isoformat()})

def register_pending(phone: str, lead_id: int):
    _pending_replies[phone] = {"lead_id": lead_id, "until": datetime.now() + timedelta(minutes=5)}
    if len(_pending_replies) > 20:
        oldest = min(_pending_replies.items(), key=lambda x: x[1]["until"])[0]
        del _pending_replies[oldest]

def get_active_pending() -> dict:
    now = datetime.now()
    active = {p: e for p, e in _pending_replies.items() if e["until"] > now}
    _pending_replies.clear(); _pending_replies.update(active)
    return active

# ── Models ──────────────────────────────────────────────────

class LeadUpdate(BaseModel):
    event_title: Optional[str] = None; event_organizer: Optional[str] = None
    current_phone: Optional[str] = None; current_name: Optional[str] = None
    pipeline_stage: Optional[str] = None; notes: Optional[str] = None
    location: Optional[str] = None; timeline_str: Optional[str] = None
    metadata_json: Optional[str] = None; deal_info: Optional[str] = None

class LeadCreate(BaseModel):
    event_title: str; event_organizer: Optional[str] = ""
    current_phone: Optional[str] = None; current_name: Optional[str] = None
    location: Optional[str] = None; notes: Optional[str] = None

class SendDraftPayload(BaseModel):
    message: str; is_llm_generated: bool = False; template_id: Optional[str] = None; pdf_url: Optional[str] = None

class ContactNodePayload(BaseModel):
    phone: str; name: Optional[str] = None; role: Optional[str] = None
    year: Optional[int] = None; is_first_hand: bool = False
    parent_id: Optional[int] = None; notes: Optional[str] = None

class GeneratePayload(BaseModel):
    template_id: int; lead_id: int; chat_history: list[dict] = []

class TemplateUpdate(BaseModel):
    name: Optional[str] = None; category: Optional[str] = None
    message: Optional[str] = None; variables: Optional[str] = None
    llm_context: Optional[str] = None; enabled: Optional[bool] = None

# ── App ─────────────────────────────────────────────────────

UPLOAD_DIR = Path(os.path.dirname(os.path.dirname(__file__))) / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)

@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db(); seed_templates()
    _log_event("[API]", "Server started on :8603")
    yield

app = FastAPI(title="CRM Chat API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://localhost:8601"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

@app.middleware("http")
async def log_requests(request, call_next):
    response = await call_next(request)
    path = request.url.path
    if "/api" in path and "/poll" not in path and "/logs" not in path:
        _log_event("[API]", f"{request.method} {path} -> {response.status_code}")
    return response

# ═══════════════════════════════════════════════════════════
# REST Endpoints
# ═══════════════════════════════════════════════════════════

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
    # Auto-add as contact node so user can switch back to it
    if data.current_phone:
        add_contact_node(lead["id"], data.current_phone,
                         name=data.current_name or data.event_title,
                         role="main_contact")
    return lead

@app.get("/api/leads")
def get_leads(tab: str = "all", search: str = "", page: int = 1, per_page: int = 25):
    raw = list_leads(order_by="COALESCE(last_contact, created_at) DESC", limit=9999)
    DB = os.path.join(os.path.dirname(os.path.dirname(__file__)), os.getenv("CRM_DB_PATH", "crm.db"))
    conn = sqlite3.connect(DB); conn.row_factory = sqlite3.Row
    lead_ids = [l["id"] for l in raw]; last_chats = {}; unread_counts = {}
    if lead_ids:
        ph = ",".join("?" for _ in lead_ids)
        rows = conn.execute(f"""SELECT lc.* FROM lead_chats lc INNER JOIN (SELECT lead_id, MAX(id) as max_id FROM lead_chats WHERE lead_id IN ({ph}) GROUP BY lead_id) latest ON lc.id = latest.max_id""", lead_ids).fetchall()
        last_chats = {r["lead_id"]: dict(r) for r in rows}
        for r in rows:
            if not r["is_outgoing"]: unread_counts[r["lead_id"]] = 1
    conn.close()
    enriched = []
    for l in raw:
        d = dict(l); lc = last_chats.get(d["id"]); d["last_chat"] = lc; d["unread"] = unread_counts.get(d["id"], 0)
        enriched.append(d)
    if search:
        s = search.lower()
        enriched = [l for l in enriched if s in (l.get("event_title") or "").lower() or s in (l.get("event_organizer") or "").lower() or s in (l.get("current_phone") or "").lower()]
    if tab == "unread": enriched = [l for l in enriched if l["unread"] > 0]
    elif tab == "ghosted": enriched = [l for l in enriched if l["pipeline_stage"] == "GHOSTED"]
    elif tab == "next_year": enriched = [l for l in enriched if l["pipeline_stage"] == "NEXT_YEAR"]
    elif tab == "active": enriched = [l for l in enriched if l["pipeline_stage"] in ACTIVE_STAGES]
    per_page = max(1, min(per_page, 9999)); total = len(enriched); start = (page - 1) * per_page
    return {"leads": enriched[start:start + per_page], "total": total, "page": page, "per_page": per_page}

@app.get("/api/leads/{lead_id}")
def get_lead_detail(lead_id: int):
    lead = get_lead(lead_id)
    if not lead: raise HTTPException(404, "Lead not found")
    return lead

@app.post("/api/leads/{lead_id}")
def update_lead_detail(lead_id: int, data: LeadUpdate):
    updates = {k: v for k, v in data.model_dump().items() if v is not None}
    if not updates: raise HTTPException(400, "No fields to update")
    result = update_lead(lead_id, updates)
    if not result: raise HTTPException(404, "Lead not found")
    return result

@app.get("/api/leads/{lead_id}/chats")
def get_chats(lead_id: int, contact_phone: str = ""):
    return [dict(c) for c in list_chats(lead_id, contact_phone or None)]

@app.get("/api/leads/{lead_id}/contacts")
def get_contacts(lead_id: int):
    return [dict(n) for n in list_contact_nodes(lead_id)]

@app.post("/api/leads/{lead_id}/contacts")
def add_contact(lead_id: int, data: ContactNodePayload):
    return add_contact_node(lead_id, data.phone, name=data.name, role=data.role, year=data.year, is_first_hand=data.is_first_hand, parent_id=data.parent_id, notes=data.notes)

@app.post("/api/leads/{lead_id}/send")
def send_message(lead_id: int, data: SendDraftPayload):
    lead = get_lead(lead_id)
    if not lead: raise HTTPException(404, "Lead not found")
    phone = lead.get("current_phone") or ""
    wa_msg = data.message
    msg_text = data.message
    if data.pdf_url:
        fname = data.pdf_url.split("/")[-1]
        pdf_link = f"http://localhost:5173{data.pdf_url}"
        wa_msg += f"\n\n📎 {fname}\n{pdf_link}"
        msg_text += f"\n\n📎 {fname}"
    result = send_wa_message(phone, wa_msg, file_url=data.pdf_url or "")
    if result.get("success"):
        chat = add_chat(lead_id, msg_text, is_outgoing=True, is_llm=data.is_llm_generated, sent_wa=True, template_id=data.template_id, contact_phone=phone)
        update_lead(lead_id, {"last_contact": datetime.now().isoformat()})
        register_pending(phone, lead_id)
        return dict(chat)
    raise HTTPException(500, result.get("error", "Send failed"))

@app.post("/api/leads/{lead_id}/draft")
def save_draft(lead_id: int, data: SendDraftPayload):
    lead = get_lead(lead_id)
    phone = (lead.get("current_phone") or "") if lead else ""
    chat = add_chat(lead_id, data.message, is_outgoing=True, is_llm=data.is_llm_generated, sent_wa=False, template_id=data.template_id, contact_phone=phone)
    update_lead(lead_id, {"last_contact": datetime.now().isoformat()})
    return dict(chat)

class TemplateCreate(BaseModel):
    name: str; category: str
    message: str = ""; llm_context: Optional[str] = None

@app.post("/api/templates")
def create_template_endpoint(data: TemplateCreate):
    if not data.name.strip():
        raise HTTPException(400, "Template name is required")
    try:
        tpl = create_template({
            "name": data.name.strip(),
            "category": data.category,
            "message": data.message or "",
            "llm_context": data.llm_context or "",
            "variables": "[]",
        })
        return tpl
    except Exception as e:
        raise HTTPException(400, f"Failed to create template: {str(e)}")

@app.get("/api/templates")
def get_templates():
    return [dict(t) for t in list_templates()]

@app.post("/api/templates/{template_id}")
def update_template_endpoint(template_id: int, data: TemplateUpdate):
    updates = {k: v for k, v in data.model_dump().items() if v is not None}
    if not updates:
        raise HTTPException(400, "No fields to update")
    result = update_template(template_id, updates)
    if not result:
        raise HTTPException(404, "Template not found")
    return result

@app.post("/api/templates/{template_id}/upload-pdf")
async def upload_template_pdf(template_id: int, file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(400, "Only PDF files are accepted")
    stem = Path(file.filename).stem
    safe = "".join(c for c in stem if c.isalnum() or c in " _-").strip() or "file"
    fname = f"tpl_{template_id}_{safe}.pdf"
    dest = UPLOAD_DIR / fname
    with dest.open("wb") as f:
        shutil.copyfileobj(file.file, f)
    pdf_path = f"/uploads/{fname}"
    result = update_template(template_id, {"pdf_path": pdf_path})
    if not result:
        dest.unlink(missing_ok=True)
        raise HTTPException(404, "Template not found")
    return result

@app.post("/api/templates/{template_id}/remove-pdf")
def remove_template_pdf(template_id: int):
    tpl = list_templates()
    tpl = next((t for t in tpl if t["id"] == template_id), None)
    if not tpl:
        raise HTTPException(404, "Template not found")
    old = tpl.get("pdf_path", "")
    if old:
        old_path = Path(os.path.dirname(os.path.dirname(__file__))) / old.lstrip("/")
        old_path.unlink(missing_ok=True)
    result = update_template(template_id, {"pdf_path": ""})
    return result

@app.post("/api/llm/generate")
def llm_generate(data: GeneratePayload):
    templates = list_templates()
    tpl = next((t for t in templates if t["id"] == data.template_id), None)
    if not tpl: raise HTTPException(404, "Template not found")
    lead = get_lead(data.lead_id)
    if not lead: raise HTTPException(404, "Lead not found")
    ctx = {"event_title": lead.get("event_title", ""), "event_organizer": lead.get("event_organizer", ""),
           "current_name": lead.get("current_name", ""), "current_phone": lead.get("current_phone", ""),
           "pipeline_stage": lead.get("pipeline_stage", "LEAD"), "location": lead.get("location", ""),
           "timeline_str": lead.get("timeline_str", ""), "emails": lead.get("emails", ""),
           "contact_persons": lead.get("contact_persons", "")}
    reply = generate_reply(template_message=tpl["message"], llm_context=tpl.get("llm_context", ""), lead_context=ctx, chat_history=data.chat_history)
    return {"reply": reply}

@app.post("/api/sync")
def trigger_sync():
    return sync_scraper_to_crm()

@app.get("/api/sync/status")
def sync_status():
    last = get_last_sync()
    return dict(last) if last else None

@app.get("/api/wa/status")
def whatsapp_status():
    try:
        status = get_wa_status()
        state = status.get("state", "unknown")
        if state == "ready": _log_event("[WhatsApp]", f"State: ready - Connected ({status.get('whitelistCount', 0)} contacts)")
        elif state == "initializing": _log_event("[WhatsApp]", "State: initializing - QR code received")
        elif state == "disconnected": _log_event("[WhatsApp]", "State: disconnected")
        return status
    except Exception:
        return {"state": "error", "message": "Failed to get status"}

@app.get("/api/logs")
def get_logs():
    wa = get_wa_status(); last_sync = get_last_sync()
    return {"services": [{"name": "WA Server", "port": 3100, "status": wa.get("state", "unknown"), "detail": f"{wa.get('whitelistCount', 0)} contacts" if wa.get("state") == "ready" else wa.get("message", "")},
            {"name": "API Server", "port": 8603, "status": "running", "detail": f"Leads: {len(list_leads(limit=9999))}"},
            {"name": "Frontend", "port": 5173, "status": "running", "detail": "Vite dev server"}],
            "last_sync": dict(last_sync) if last_sync else None, "events": list(_event_log)}

@app.get("/api/wa/poll")
def poll_wa_incoming(since: int = 0):
    try:
        result = poll_incoming(since)
        if not result.get("messages"): return {"messages": [], "lastId": since}
        _log_event("[WhatsApp]", f"Poll found {len(result['messages'])} incoming message(s)")
        leads = list_leads(limit=9999); saved = []
        for msg in result["messages"]:
            phone = msg["phoneNumber"]; matched_id = None
            for lead in leads:
                lp = lead.get("current_phone") or ""
                if lp and phone_matches(lp, phone): matched_id = lead["id"]; break
            if not matched_id:
                mapped = get_lead_by_internal_id(phone)
                if mapped: matched_id = mapped["id"]
            if not matched_id:
                pending = get_active_pending()
                if len(pending) == 1:
                    p_phone, p_entry = next(iter(pending.items()))
                    matched_id = p_entry["lead_id"]; map_internal_id(phone, matched_id, p_phone, "auto")
                elif len(pending) > 1:
                    for p_phone, p_entry in pending.items():
                        if phone_matches(p_phone, phone):
                            matched_id = p_entry["lead_id"]; map_internal_id(phone, matched_id, p_phone, "auto"); break
            if not matched_id:
                active = [l for l in leads if l.get("last_contact")]
                if active:
                    active.sort(key=lambda l: l["last_contact"] or "", reverse=True)
                    matched_id = active[0]["id"]; lp = active[0].get("current_phone") or ""
                    map_internal_id(phone, matched_id, lp, "auto")
            if matched_id:
                contact = phone
                _db = sqlite3.connect(os.path.join(os.path.dirname(os.path.dirname(__file__)), os.getenv("CRM_DB_PATH", "crm.db")))
                _db.row_factory = sqlite3.Row
                _row = _db.execute("SELECT lead_phone FROM internal_id_map WHERE internal_id=? AND lead_phone!=''", (phone,)).fetchone()
                _db.close()
                if _row and _row["lead_phone"]: contact = _row["lead_phone"]
                chat = add_chat(matched_id, msg["body"], is_outgoing=False, sent_wa=True, contact_phone=contact)
                _log_event("[WhatsApp]", f"Incoming from {phone} -> lead #{matched_id}: {msg['body'][:60]}")
                saved.append({"lead_id": matched_id, "chat": dict(chat)})
        return {"messages": saved, "lastId": result.get("lastId", since)}
    except Exception: return {"messages": [], "lastId": since}

# ═══════════════════════════════════════════════════════════
# Sales Report Endpoints
# ═══════════════════════════════════════════════════════════

class ReportCreate(BaseModel):
    period_start: str; period_end: str; report_data: str = "{}"; notes: str = ""

class ReportUpdate(BaseModel):
    period_start: Optional[str] = None; period_end: Optional[str] = None
    report_data: Optional[str] = None; notes: Optional[str] = None

@app.get("/api/sales-reports/summary")
def get_sales_summary():
    by_stage = {}
    for r in report_category_stats():
        by_stage[r["pipeline_stage"]] = r["cnt"]
    total = count_total_leads()
    return {"total_leads": total, "by_stage": by_stage}

@app.get("/api/sales-reports")
def get_sales_reports():
    return list_sales_reports()

@app.post("/api/sales-reports")
def create_sales_report_endpoint(data: ReportCreate):
    return create_sales_report(data.period_start, data.period_end, data.report_data, data.notes)

@app.post("/api/sales-reports/{report_id}")
def update_sales_report_endpoint(report_id: int, data: ReportUpdate):
    updates = {k: v for k, v in data.model_dump().items() if v is not None}
    result = update_sales_report(report_id, updates)
    if not result:
        raise HTTPException(404, "Report not found")
    return result

@app.post("/api/sales-reports/{report_id}/delete")
def delete_sales_report_endpoint(report_id: int):
    ok = delete_sales_report(report_id)
    return {"ok": ok}

@app.post("/api/leads/by-ids")
def get_leads_by_ids_endpoint(lead_ids: list[int]):
    """Fetch leads by a list of IDs."""
    return get_leads_by_ids(lead_ids)

@app.post("/api/leads/tooltip-data")
def get_leads_tooltip_data_endpoint(lead_ids: list[int]):
    """Fetch lightweight tooltip data for leads (only essential fields for better performance)."""
    return get_leads_tooltip_data(lead_ids)

@app.get("/api/leads/search-by-name/{name}")
def search_lead_by_name_endpoint(name: str):
    """Search for a lead by event title or organizer name."""
    result = search_lead_by_name(name)
    if not result:
        raise HTTPException(404, "Lead not found")
    return result

# ── WebSocket ───────────────────────────────────────────────

class ConnectionManager:
    def __init__(self): self.active: list[WebSocket] = []
    async def connect(self, ws: WebSocket): await ws.accept(); self.active.append(ws)
    def disconnect(self, ws: WebSocket):
        if ws in self.active: self.active.remove(ws)
    async def broadcast(self, data: dict):
        for ws in self.active:
            try: await ws.send_json(data)
            except Exception: self.active.remove(ws)

manager = ConnectionManager()

@app.websocket("/ws/incoming")
async def ws_incoming(ws: WebSocket):
    await manager.connect(ws); last_id = 0
    try:
        while True:
            import asyncio; await asyncio.sleep(3)
            try:
                result = poll_incoming(last_id)
                if result.get("messages"):
                    for msg in result["messages"]:
                        leads = list_leads(limit=9999); phone = msg["phoneNumber"]; matched = None
                        for lead in leads:
                            lp = lead.get("current_phone") or ""
                            if lp and phone_matches(lp, phone): matched = lead; break
                        if not matched:
                            mapped = get_lead_by_internal_id(phone)
                            if mapped: matched = mapped
                        if matched:
                            add_chat(matched["id"], msg["body"], is_outgoing=False, sent_wa=True)
                            await manager.broadcast({"type": "incoming", "lead_id": matched["id"], "message": msg["body"], "timestamp": datetime.now().isoformat()})
                last_id = result.get("lastId", last_id)
            except Exception: pass
    except WebSocketDisconnect: manager.disconnect(ws)

# ── Run ─────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8603)
