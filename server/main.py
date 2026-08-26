"""
FastAPI Backend for CRM Chat (Vite + React frontend)
Wraps existing db.py, llm_service.py, wa_client.py, sync_service.py
"""
import json, os, sys, sqlite3, shutil, asyncio, secrets
from datetime import datetime, timedelta
from typing import Optional
from collections import deque
from pathlib import Path

from dotenv import load_dotenv
load_dotenv(os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"))
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from db import init_db, get_lead, get_leads_by_ids, get_leads_tooltip_data, search_lead_by_name, update_lead, list_chats, add_chat, list_leads, list_templates, update_template, create_template, list_contact_nodes, add_contact_node, get_last_sync, get_lead_by_internal_id, map_internal_id, create_lead
from seed_templates import seed_templates
from wa_client import get_wa_status, poll_incoming, phone_matches, send_wa_message, check_wa_number
from llm_service import generate_reply
from sync_service import sync_scraper_to_crm
from db import DB_PATH, overall_funnel_stats, rejection_reasons_breakdown, rejected_leads_list, funnel_leads_by_bucket, update_rejection_reasons, update_rejection_notes, get_rejection_reasons, set_rejection_reasons, weekly_conversion_trend, list_sales_reports, get_sales_report, create_sales_report, update_sales_report, delete_sales_report
from db import count_users, get_user_by_username, get_user_by_id, list_users, create_user, update_user
from db import add_lead_state, list_lead_states, get_lead_state, update_lead_state, remove_lead_state, list_lead_activity
from db import daily_kanban, classify_terminal, remove_lead_from_day
from db import (
    get_sop_folder, get_sop_folder_by_slug, list_sop_folders, create_sop_folder, update_sop_folder, delete_sop_folder,
    list_sop_articles, get_sop_article, get_sop_article_by_slug, create_sop_article, update_sop_article, delete_sop_article,
    create_sop_step, update_sop_step, delete_sop_step, outdent_sop_step, indent_sop_step,
)
import auth
import constants

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, UploadFile, File, Depends, Header, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from contextlib import asynccontextmanager
from pydantic import BaseModel

# ── In-memory state ────────────────────────────────────────

_event_log: deque = deque(maxlen=200)

# How long after a cold outreach we consider a lead "pending a reply".
# Was 5 minutes (in-memory dict, lost on every restart). Now 72h, sourced
# from leads.last_contact so it survives pm2 restarts. Cold leads often reply
# hours or days later — the short TTL was silently dropping most replies
# (especially LID-routed ones that fall through Layers 1-2).
PENDING_REPLY_TTL_HOURS = 72
# Stricter window for the Layer 3 AUTO-CLAIM gate. A reply is only auto-assigned
# to a pending lead if exactly one lead was contacted within this window.
# Conservative to avoid cross-assignment when many cold outreaches go out.
L3_AUTOCLAIM_WINDOW_HOURS = 24

ACTIVE_STAGES = {"LEAD", "FIRST_CONTACT", "CONTACT_HUNT", "NEGOTIATION", "PORTFOLIO_SENT", "MEETING_SETUP"}

def _log_event(source: str, msg: str):
    _event_log.append({"source": source, "message": msg, "timestamp": datetime.now().isoformat()})

def register_pending(phone: str, lead_id: int):
    # Pending state is now derived from leads.last_contact (updated by the
    # /api/leads/{id}/send handler at line ~469). This function is kept as a
    # no-op for call-site compatibility + future instrumentation.
    return None

def get_active_pending() -> dict:
    # Returns {phone: {"lead_id": int}} for every lead whose last_contact falls
    # within PENDING_REPLY_TTL_HOURS. Source of truth = leads table, so it
    # survives pm2 restarts (the in-memory dict was wiped on every restart —
    # 95 of them so far — breaking auto-mapping for any lead contacted before
    # a restart).
    cutoff = datetime.now() - timedelta(hours=PENDING_REPLY_TTL_HOURS)
    rows = list_leads(limit=9999)
    out = {}
    for l in rows:
        lc = l.get("last_contact")
        if not lc:
            continue
        try:
            lc_dt = datetime.fromisoformat(lc.replace("Z", ""))
        except Exception:
            try:
                lc_dt = datetime.strptime(lc, "%Y-%m-%d %H:%M:%S")
            except Exception:
                continue
        if lc_dt >= cutoff:
            phone = l.get("current_phone") or ""
            if phone:
                out[phone] = {"lead_id": l["id"]}
    return out

def _pending_within(hours: int) -> list[dict]:
    # Returns leads contacted within the last `hours` hours, most recent first.
    cutoff = datetime.now() - timedelta(hours=hours)
    rows = list_leads(limit=9999)
    out = []
    for l in rows:
        lc = l.get("last_contact")
        if not lc:
            continue
        try:
            lc_dt = datetime.fromisoformat(lc.replace("Z", ""))
        except Exception:
            try:
                lc_dt = datetime.strptime(lc, "%Y-%m-%d %H:%M:%S")
            except Exception:
                continue
        if lc_dt >= cutoff:
            out.append(l)
    out.sort(key=lambda l: l.get("last_contact") or "", reverse=True)
    return out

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

class LoginPayload(BaseModel):
    username: str; password: str

class UserCreate(BaseModel):
    username: str; display_name: str; password: str; role: str = "sales"

class UserUpdate(BaseModel):
    display_name: Optional[str] = None; role: Optional[str] = None
    active: Optional[bool] = None; password: Optional[str] = None

class ChangePasswordPayload(BaseModel):
    old_password: str; new_password: str

class StateCreate(BaseModel):
    condition: str; tag: str
    contact_node_id: Optional[int] = None
    fu_datetime: Optional[str] = None
    gmeet_datetime: Optional[str] = None
    note: Optional[str] = None
    at_date: Optional[str] = None

class StateUpdate(BaseModel):
    fu_datetime: Optional[str] = None
    gmeet_datetime: Optional[str] = None
    note: Optional[str] = None

class ClassifyPayload(BaseModel):
    column: str
    at_date: Optional[str] = None
    reasons: Optional[list[str]] = None   # required (>=1) when column == 'rejected'

class RejectionReasonsUpdate(BaseModel):
    reasons: list[str]
    renames: Optional[dict[str, str]] = None   # old label -> new label, retroactively relabels history

class RemoveFromDayPayload(BaseModel):
    date: str

class AddToBoardPayload(BaseModel):
    date: str
    source: Optional[str] = None   # 'manual' | 'database'

class SopFolderCreate(BaseModel):
    name: str
    parent_id: Optional[int] = None
    audience: str = "internal"   # 'internal' | 'client' — which knowledge base this folder belongs to

class SopFolderUpdate(BaseModel):
    name: Optional[str] = None
    parent_id: Optional[int] = None
    order_index: Optional[int] = None

class SopArticleCreate(BaseModel):
    folder_id: int
    title: str
    summary: Optional[str] = None

class SopArticleUpdate(BaseModel):
    title: Optional[str] = None
    summary: Optional[str] = None
    folder_id: Optional[int] = None
    is_published: Optional[bool] = None
    order_index: Optional[int] = None
    slug: Optional[str] = None

class SopStepCreate(BaseModel):
    parent_id: Optional[int] = None
    title: str
    description_html: Optional[str] = ""

class SopStepUpdate(BaseModel):
    title: Optional[str] = None
    description_html: Optional[str] = None
    order_index: Optional[int] = None

# ── Auth helpers ─────────────────────────────────────────────

def _public_user(u: dict) -> dict:
    """Strip the password hash before returning a user to clients."""
    return {k: v for k, v in u.items() if k != "password_hash"}

def _extract_token(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.split()
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1]
    return authorization  # allow raw token too

def current_user(authorization: Optional[str] = Header(default=None)) -> dict:
    """FastAPI dependency: resolves the logged-in user from the Bearer token."""
    payload = auth.verify_token(_extract_token(authorization) or "")
    if not payload:
        raise HTTPException(401, "Not authenticated")
    user = get_user_by_id(payload["uid"])
    if not user or not user.get("active"):
        raise HTTPException(401, "User inactive or not found")
    return user

def require_manager(user: dict = Depends(current_user)) -> dict:
    if user.get("role") != "manager":
        raise HTTPException(403, "Manager role required")
    return user

def _seed_initial_users():
    """Seed the initial roster once (only if no users exist yet)."""
    if count_users() > 0:
        return
    seed = [
        ("dzaki@av.com", "Dzaki", "lead123", "manager"),
        ("yahya@av.com", "Yahya", "yhy12", "sales"),
    ]
    for username, display, pw, role in seed:
        create_user(username, display, auth.hash_password(pw), role=role, must_change_pw=False)
    _log_event("[Auth]", f"Seeded {len(seed)} initial user account(s)")

# ── App ─────────────────────────────────────────────────────

UPLOAD_DIR = Path(os.path.dirname(os.path.dirname(__file__))) / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)

@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db(); seed_templates(); _seed_initial_users()
    _log_event("[API]", "Server started on :8603")

    # Background poller: pulls new WA messages from the WA server's /incoming
    # buffer every 3 seconds, matches to leads, saves to DB, and broadcasts via
    # WebSocket. This makes the system self-sufficient — no HTTP client polling.
    # The FE is now a passive WS subscriber.
    poller_task = asyncio.create_task(_incoming_poller())

    yield

    # Shutdown: cancel the poller
    poller_task.cancel()
    try: await poller_task
    except asyncio.CancelledError: pass


async def _incoming_poller():
    """Background loop that processes incoming WA messages every 3 seconds.
    Uses process_incoming_once() (shared with /api/wa/poll endpoint)."""
    await asyncio.sleep(2)  # grace period on startup
    while True:
        try:
            await process_incoming_once()
        except Exception as e:
            _log_event("[API]", f"poller error: {e}")
        await asyncio.sleep(3)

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

# Whole-app auth gate: every /api/* call needs a valid token except the login endpoint.
# (/uploads stays public so WA-shared PDF links keep working; /ws is gated in its handler.)
# /api/faq/* is the client-facing FAQ — deliberately public, same reasoning as /uploads,
# so a shared FAQ link works for a client who has no CRM login (see 9.SOPinternalnFAQ.md §6).
# Only GET routes exist under /api/faq/*; all SOP/FAQ writes live under /api/sop/* and stay gated.
_AUTH_EXEMPT = {"/api/auth/login"}

@app.middleware("http")
async def auth_gate(request: Request, call_next):
    path = request.url.path
    if (request.method == "OPTIONS" or not path.startswith("/api") or path in _AUTH_EXEMPT
            or path.startswith("/api/faq/")):
        return await call_next(request)
    token = _extract_token(request.headers.get("authorization"))
    if not auth.verify_token(token or ""):
        return JSONResponse({"detail": "Not authenticated"}, status_code=401)
    return await call_next(request)

# ═══════════════════════════════════════════════════════════
# Auth & Users
# ═══════════════════════════════════════════════════════════

@app.post("/api/auth/login")
def login(data: LoginPayload):
    user = get_user_by_username(data.username)
    if not user or not user.get("active") or not auth.verify_password(data.password, user["password_hash"]):
        raise HTTPException(401, "Invalid username or password")
    token = auth.create_token(user["id"], user["role"])
    _log_event("[Auth]", f"Login: {user['username']} ({user['role']})")
    return {"token": token, "user": _public_user(user)}

@app.get("/api/auth/me")
def auth_me(user: dict = Depends(current_user)):
    return _public_user(user)

@app.post("/api/auth/logout")
def logout(user: dict = Depends(current_user)):
    # Stateless tokens — client discards it. Endpoint exists for symmetry/logging.
    _log_event("[Auth]", f"Logout: {user['username']}")
    return {"ok": True}

@app.post("/api/auth/change-password")
def change_password(data: ChangePasswordPayload, user: dict = Depends(current_user)):
    if not auth.verify_password(data.old_password, user["password_hash"]):
        raise HTTPException(400, "Current password is incorrect")
    if len(data.new_password) < 4:
        raise HTTPException(400, "New password too short")
    update_user(user["id"], {"password_hash": auth.hash_password(data.new_password), "must_change_pw": 0})
    return {"ok": True}

@app.get("/api/users")
def get_users(_: dict = Depends(require_manager)):
    return list_users()

@app.post("/api/users")
def add_user(data: UserCreate, _: dict = Depends(require_manager)):
    if get_user_by_username(data.username):
        raise HTTPException(400, "Username already exists")
    if data.role not in ("sales", "manager"):
        raise HTTPException(400, "Invalid role")
    u = create_user(data.username, data.display_name, auth.hash_password(data.password), role=data.role)
    return _public_user(u)

@app.post("/api/users/{user_id}")
def edit_user(user_id: int, data: UserUpdate, _: dict = Depends(require_manager)):
    patch: dict = {}
    if data.display_name is not None: patch["display_name"] = data.display_name
    if data.role is not None: patch["role"] = data.role
    if data.active is not None: patch["active"] = int(data.active)
    if data.password: patch["password_hash"] = auth.hash_password(data.password)
    u = update_user(user_id, patch)
    if not u:
        raise HTTPException(404, "User not found")
    return _public_user(u)

# ═══════════════════════════════════════════════════════════
# SOP Tracker — Lead States & Activity
# ═══════════════════════════════════════════════════════════

@app.get("/api/sop/meta")
def sop_meta(_: dict = Depends(current_user)):
    """Taxonomy for the interaction logger UI."""
    return {"conditions": list(constants.SOP_CONDITIONS), "tags": constants.SOP_TAGS}

@app.get("/api/leads/{lead_id}/states")
def get_lead_states(lead_id: int, _: dict = Depends(current_user)):
    return list_lead_states(lead_id, active_only=True)

@app.post("/api/leads/{lead_id}/states")
def add_state(lead_id: int, data: StateCreate, user: dict = Depends(current_user)):
    tagdef = constants.SOP_TAGS.get(data.tag)
    if not tagdef:
        raise HTTPException(400, "Unknown tag")
    if data.condition not in constants.SOP_CONDITIONS or tagdef["condition"] != data.condition:
        raise HTTPException(400, "Tag does not belong to that condition")
    lead = get_lead(lead_id)
    if not lead:
        raise HTTPException(404, "Lead not found")
    advance = constants.compute_stage_advance(lead.get("pipeline_stage"), data.tag)
    state = add_lead_state(
        lead_id, data.condition, data.tag,
        user_id=user["id"], contact_node_id=data.contact_node_id,
        fu_datetime=data.fu_datetime, gmeet_datetime=data.gmeet_datetime,
        note=data.note, advance_stage=advance, at_date=data.at_date,
    )
    return {"state": state, "advanced_stage": advance}

@app.post("/api/states/{state_id}")
def edit_state(state_id: int, data: StateUpdate, user: dict = Depends(current_user)):
    updated = update_lead_state(state_id, data.model_dump(exclude_none=True), user_id=user["id"])
    if not updated:
        raise HTTPException(404, "State not found")
    return updated

@app.post("/api/states/{state_id}/remove")
def delete_state(state_id: int, user: dict = Depends(current_user)):
    ok = remove_lead_state(state_id, user_id=user["id"])
    if not ok:
        raise HTTPException(404, "State not found")
    return {"ok": True}

@app.get("/api/activity")
def get_activity(lead_id: Optional[int] = None, date: Optional[str] = None,
                 user_id: Optional[int] = None, _: dict = Depends(current_user)):
    return list_lead_activity(lead_id=lead_id, date=date, user_id=user_id)

@app.get("/api/sales-reports/daily")
def get_daily_kanban(start: str, end: str, _: dict = Depends(current_user)):
    """Per-day kanban + weekly roll-up, derived from the activity log.

    Also auto-upserts the matching sales_reports row with the current kanban
    snapshot as report_data, so the weekly report stays synchronized with the
    daily breakdown automatically (no manual save needed).
    """
    res = daily_kanban(start, end)

    # Auto-populate the weekly sales_reports entry with this kanban snapshot.
    # This ensures the 'auto weekly report' always reflects the latest daily
    # breakdown data. Uses the period_start/end as the unique key.
    try:
        import json as _json
        snapshot = {
            "days": [{"date": d["date"], "total": d["total"],
                       "columns": {k: len(v) for k, v in d["columns"].items()}}
                      for d in res["days"]],
            "week": {"total": res["week"]["total"],
                      "columns": {k: len(v) for k, v in res["week"]["columns"].items()}},
            "generated_at": datetime.now().isoformat(),
        }
        # Check if a report for this period already exists
        existing = list_sales_reports()
        match = next((r for r in existing if r["period_start"] == start and r["period_end"] == end), None)
        if match:
            update_sales_report(match["id"], {"report_data": _json.dumps(snapshot), "notes": "Auto-synced from daily kanban"})
        else:
            create_sales_report(start, end, _json.dumps(snapshot), "Auto-synced from daily kanban")
    except Exception as e:
        _log_event("[API]", f"Auto-report sync failed: {e}")

    return {"columns": constants.DAILY_COLUMNS,
            "labels": constants.DAILY_COLUMN_LABELS,
            "days": res["days"], "week": res["week"]}

@app.post("/api/leads/{lead_id}/classify")
def classify_lead(lead_id: int, data: ClassifyPayload, user: dict = Depends(current_user)):
    """Drag-drop a lead into a column: logged as a 'move' to that column."""
    lead = get_lead(lead_id)
    if not lead:
        raise HTTPException(404, "Lead not found")
    column = data.column
    label = constants.DAILY_COLUMN_LABELS.get(column, column)
    if column in constants.COLUMN_TAG:
        tag = constants.COLUMN_TAG[column]
        cond = constants.SOP_TAGS[tag]["condition"]
        advance = constants.compute_stage_advance(lead.get("pipeline_stage"), tag)
        state = add_lead_state(lead_id, cond, tag, user_id=user["id"], advance_stage=advance,
                               at_date=data.at_date, log_action="move", log_detail=label)
        return {"ok": True, "state": state, "advanced_stage": advance}
    elif column in constants.TERMINAL_COLUMNS:
        detail = label
        if column == "rejected":
            reasons = [r.strip() for r in (data.reasons or []) if r and r.strip()]
            if not reasons:
                raise HTTPException(400, "At least one reason is required when rejecting a lead")
            detail = json.dumps({"reasons": reasons, "notes": ""})
        stage = classify_terminal(lead_id, column, user_id=user["id"], at_date=data.at_date,
                                  log_action="move", log_detail=detail)
        return {"ok": True, "stage": stage}
    raise HTTPException(400, "Unknown column")

@app.post("/api/leads/{lead_id}/add-to-board")
def add_to_board(lead_id: int, data: AddToBoardPayload, user: dict = Depends(current_user)):
    """Add a lead onto the Kanban (Approached) — logged distinctly with its source."""
    lead = get_lead(lead_id)
    if not lead:
        raise HTTPException(404, "Lead not found")
    src = "manual input" if data.source == "manual" else "from database"
    state = add_lead_state(lead_id, "new_lead", "no_reply", user_id=user["id"],
                           at_date=data.date, log_action="add_to_board", log_detail=src)
    return {"ok": True, "state": state}

@app.post("/api/leads/{lead_id}/remove-from-day")
def remove_from_day(lead_id: int, data: RemoveFromDayPayload, _: dict = Depends(current_user)):
    """Remove a mistakenly-added lead from a day's kanban board."""
    removed = remove_lead_from_day(lead_id, data.date)
    return {"ok": True, "removed": removed}

# ═══════════════════════════════════════════════════════════
# SOP Internal / Client FAQ — Knowledge Base
# (see Context/9.SOPinternalnFAQ.md — folders > articles > nested steps,
#  shared tables, split by `audience`. /api/sop/* = internal, auth-gated.
#  /api/faq/* = client-facing, public — exempted in auth_gate above.)
# ═══════════════════════════════════════════════════════════

@app.get("/api/sop/folders")
def sop_list_folders(audience: str = "internal", _: dict = Depends(current_user)):
    if audience not in ("internal", "client"):
        raise HTTPException(400, "Invalid audience")
    return list_sop_folders(audience)

@app.get("/api/sop/folders/by-slug/{slug}")
def sop_get_folder_by_slug(slug: str, _: dict = Depends(current_user)):
    """Resolves a folder deep-link like /sop/offer to its folder (and audience)."""
    folder = get_sop_folder_by_slug(slug)
    if not folder:
        raise HTTPException(404, "Folder not found")
    return folder

@app.post("/api/sop/folders")
def sop_create_folder(data: SopFolderCreate, _: dict = Depends(require_manager)):
    if not data.name.strip():
        raise HTTPException(400, "Folder name is required")
    if data.audience not in ("internal", "client"):
        raise HTTPException(400, "Invalid audience")
    return create_sop_folder(data.audience, data.name.strip(), data.parent_id)

@app.post("/api/sop/folders/{folder_id}")
def sop_update_folder(folder_id: int, data: SopFolderUpdate, _: dict = Depends(require_manager)):
    updates = {k: v for k, v in data.model_dump().items() if v is not None}
    result = update_sop_folder(folder_id, updates)
    if not result:
        raise HTTPException(404, "Folder not found")
    return result

@app.post("/api/sop/folders/{folder_id}/delete")
def sop_delete_folder(folder_id: int, _: dict = Depends(require_manager)):
    if not delete_sop_folder(folder_id):
        raise HTTPException(404, "Folder not found")
    return {"ok": True}

@app.get("/api/sop/articles")
def sop_list_articles(folder_id: Optional[int] = None, _: dict = Depends(current_user)):
    return list_sop_articles(folder_id=folder_id)

@app.get("/api/sop/articles/{article_id}")
def sop_get_article(article_id: int, _: dict = Depends(current_user)):
    article = get_sop_article(article_id)
    if not article:
        raise HTTPException(404, "Article not found")
    return article

@app.post("/api/sop/articles")
def sop_create_article(data: SopArticleCreate, user: dict = Depends(require_manager)):
    if not data.title.strip():
        raise HTTPException(400, "Title is required")
    folder = get_sop_folder(data.folder_id)
    if not folder:
        raise HTTPException(404, "Folder not found")
    return create_sop_article({
        "folder_id": data.folder_id, "audience": folder["audience"],
        "title": data.title.strip(), "summary": data.summary,
        "created_by": user["id"],
    })

@app.post("/api/sop/articles/{article_id}")
def sop_update_article(article_id: int, data: SopArticleUpdate, _: dict = Depends(require_manager)):
    updates = {k: v for k, v in data.model_dump().items() if v is not None}
    result = update_sop_article(article_id, updates)
    if not result:
        raise HTTPException(404, "Article not found")
    return result

@app.post("/api/sop/articles/{article_id}/delete")
def sop_delete_article(article_id: int, _: dict = Depends(require_manager)):
    if not delete_sop_article(article_id):
        raise HTTPException(404, "Article not found")
    return {"ok": True}

@app.post("/api/sop/articles/{article_id}/steps")
def sop_create_step(article_id: int, data: SopStepCreate, _: dict = Depends(require_manager)):
    if not get_sop_article(article_id):
        raise HTTPException(404, "Article not found")
    if not data.title.strip():
        raise HTTPException(400, "Step title is required")
    return create_sop_step(article_id, data.parent_id, data.title.strip(), data.description_html or "")

@app.post("/api/sop/steps/{step_id}")
def sop_update_step(step_id: int, data: SopStepUpdate, _: dict = Depends(require_manager)):
    updates = {k: v for k, v in data.model_dump().items() if v is not None}
    result = update_sop_step(step_id, updates)
    if not result:
        raise HTTPException(404, "Step not found")
    return result

@app.post("/api/sop/steps/{step_id}/delete")
def sop_delete_step(step_id: int, _: dict = Depends(require_manager)):
    if not delete_sop_step(step_id):
        raise HTTPException(404, "Step not found")
    return {"ok": True}

@app.post("/api/sop/steps/{step_id}/outdent")
def sop_outdent_step(step_id: int, _: dict = Depends(require_manager)):
    """Promote a step one level up (out of its parent), inserted right after that parent."""
    result = outdent_sop_step(step_id)
    if not result:
        raise HTTPException(400, "Step not found, or already top-level")
    return result

@app.post("/api/sop/steps/{step_id}/indent")
def sop_indent_step(step_id: int, _: dict = Depends(require_manager)):
    """Demote a step one level down, becoming the last child of its preceding sibling."""
    result = indent_sop_step(step_id)
    if not result:
        raise HTTPException(400, "Step not found, or no preceding sibling to indent under")
    return result

@app.post("/api/sop/upload")
async def sop_upload_media(file: UploadFile = File(...), _: dict = Depends(require_manager)):
    """Image/video upload for step descriptions — separate uploads/sop/ subfolder,
    stricter mime allow-list than the template-PDF upload."""
    ctype = file.content_type or ""
    if not (ctype.startswith("image/") or ctype.startswith("video/")):
        raise HTTPException(400, "Only image or video files are accepted")
    sop_dir = UPLOAD_DIR / "sop"
    sop_dir.mkdir(exist_ok=True)
    stem = Path(file.filename or "file").stem
    safe = "".join(c for c in stem if c.isalnum() or c in " _-").strip() or "file"
    ext = Path(file.filename or "").suffix.lower()
    fname = f"{safe}_{secrets.token_hex(4)}{ext}"
    dest = sop_dir / fname
    with dest.open("wb") as f:
        shutil.copyfileobj(file.file, f)
    return {"url": f"/uploads/sop/{fname}"}

# ── Client FAQ (public — no auth; see auth_gate exemption above) ──

@app.get("/api/faq/folders")
def faq_list_folders():
    return list_sop_folders("client")

@app.get("/api/faq/articles")
def faq_list_articles(folder_id: int):
    return list_sop_articles(folder_id=folder_id, audience="client", published_only=True)

@app.get("/api/faq/articles/{slug}")
def faq_get_article(slug: str):
    article = get_sop_article_by_slug(slug, audience="client", published_only=True)
    if not article:
        raise HTTPException(404, "Article not found")
    return article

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
        "source": "manual",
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
        # Learn the recipient's Linked Device ID (LID) at send-time and persist
        # LID<->lead so future replies (which carry this same LID in message.from)
        # match via Layer 2 (get_lead_by_internal_id) deterministically — instead
        # of being dropped as "Unclaimed" (phone-number heuristics can't resolve
        # LIDs on linked-device sessions).
        lid = result.get("lid")
        if lid:
            lid_clean = str(lid).split("@")[0]
            map_internal_id(lid_clean, lead_id, phone, "manual")
            _log_event("[WhatsApp]", f"🔗 LID {lid_clean} -> lead #{lead_id} ({phone})")
        ack = result.get("ack")
        ack_label = {1: "sent", 2: "delivered", 3: "read"}.get(ack, f"ack={ack}" if ack is not None else "")
        preview = msg_text[:50].replace("\n", " ")
        _log_event("[WhatsApp]", f"✓ Sent to {phone} ({ack_label}) — lead #{lead_id}: {preview}")
        return dict(chat)
    err = result.get("error") or result.get("detail") or "Unknown error"
    preview = msg_text[:50].replace("\n", " ")
    # Differentiate failure causes for the UI log:
    #   - NUMBER NOT ON WHATSAPP: recipient isn't registered on WA
    #   - RATE-LIMITED: valid WA number but sender's account is restricted
    #   - generic error: anything else (network, internal, etc.)
    # Pre-check via /api/wa/check (1 extra HTTP call to wa-server) for an accurate
    # 'registered' verdict — pattern-matching on `detail` alone is fragile because
    # WA can change its error message format.
    wa_check = check_wa_number(phone)
    if not wa_check.get("registered"):
        _log_event("[WhatsApp]",
            f"✗ FAILED to {phone} — lead #{lead_id}: NUMBER NOT ON WHATSAPP. msg: {preview}")
    elif result.get("ack") == -1:
        _log_event("[WhatsApp]",
            f"✗ FAILED to {phone} — lead #{lead_id}: RATE-LIMITED (ack=-1, valid number rejected). msg: {preview}")
    else:
        _log_event("[WhatsApp]",
            f"✗ FAILED to {phone} — lead #{lead_id}: {err}. msg: {preview}")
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

@app.get("/api/wa/check")
def whatsapp_check_number(phone: str):
    """Check whether a number is registered on WhatsApp AND whether the lead has
    prior chat history. Returns:
      { phone, registered, is_cold, prior_chat_count, warning? }
    Frontend uses this to show a cold-outreach warning BEFORE attempting a send,
    so the user is aware their account may be rate-limited from new conversations.
    """
    if not phone:
        raise HTTPException(400, "phone query param is required")
    wa = check_wa_number(phone)
    registered = bool(wa.get("registered"))
    # Count prior chats for this phone across all leads (warm vs cold).
    # A lead is "cold" if we have NO record of a successful two-way exchange —
    # i.e. no incoming reply has ever been logged for this phone. Outgoing-only
    # rows don't count (they may be failed sends like the ack=-1 case).
    prior_outgoing = 0
    prior_incoming = 0
    try:
        db = sqlite3.connect(os.path.join(os.path.dirname(os.path.dirname(__file__)), "crm.db"))
        db.row_factory = sqlite3.Row
        prior_outgoing = db.execute(
            "SELECT COUNT(*) AS n FROM lead_chats WHERE contact_phone = ? AND is_outgoing = 1 AND message != ''",
            (phone,),
        ).fetchone()["n"] or 0
        prior_incoming = db.execute(
            "SELECT COUNT(*) AS n FROM lead_chats WHERE contact_phone = ? AND is_outgoing = 0 AND message != ''",
            (phone,),
        ).fetchone()["n"] or 0
        db.close()
    except Exception:
        pass
    # "Warm" = recipient has actually replied at least once. Otherwise cold.
    is_cold = prior_incoming == 0
    result = {
        "phone": phone,
        "registered": registered,
        "formatted": wa.get("formatted", ""),
        "waId": wa.get("waId"),
        "is_cold": is_cold,
        "prior_outgoing": prior_outgoing,
        "prior_incoming": prior_incoming,
    }
    if not registered:
        result["warning"] = wa.get("detail") or wa.get("error") or "Number is not on WhatsApp"
        _log_event("[WhatsApp]", f"⚠ {phone} NOT on WhatsApp — send will fail")
    elif is_cold:
        result["warning"] = (
            "Cold contact (no prior chat). WhatsApp may rate-limit or silently drop "
            "first-time messages if you've been doing bulk cold outreach. Send anyway?"
        )
        _log_event("[WhatsApp]", f"⚠ {phone} cold contact (no prior reply) — send may be rate-limited")
    if wa.get("error") and not registered:
        result["error"] = wa["error"]
    return result

@app.get("/api/logs")
def get_logs():
    wa = get_wa_status(); last_sync = get_last_sync()
    return {"services": [{"name": "WA Server", "port": 3100, "status": wa.get("state", "unknown"), "detail": f"{wa.get('whitelistCount', 0)} contacts" if wa.get("state") == "ready" else wa.get("message", "")},
            {"name": "API Server", "port": 8603, "status": "running", "detail": f"Leads: {len(list_leads(limit=9999))}"},
            {"name": "Frontend", "port": 5173, "status": "running", "detail": "Vite dev server"}],
            "last_sync": dict(last_sync) if last_sync else None, "events": list(_event_log)}

# ── WebSocket infrastructure ─────────────────────────────────
# Defined here (before process_incoming_once) because process_incoming_once
# references `manager` for broadcasting. Order matters in Python.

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

async def process_incoming_once() -> list[dict]:
    """Pull new WA messages from the WA server's /incoming buffer (destructive
    read), match each to a lead via Layer 1-4, save to DB, broadcast via WS,
    and log. Returns the list of saved chats.

    Single source of truth for incoming-message processing. Called ONLY from
    the background poller task started in lifespan() — runs every 3s so the
    system works without any HTTP polling from the FE (WS-only client).
    """
    try:
        result = poll_incoming(0)  # since=0 because /incoming consumes (destructive)
        if not result.get("messages"):
            return []
        _log_event("[WhatsApp]", f"Poll found {len(result['messages'])} incoming message(s)")
        leads = list_leads(limit=9999); saved = []
        for msg in result["messages"]:
            body = (msg.get("body") or "").strip()
            if not body:
                # Skip empty/receipt messages — they're delivered/read status
                # events that the WA server emits as empty-body incoming messages.
                # Saving them creates noise in the chat history + wrong LID mapping.
                continue
            phone = msg["phoneNumber"]; matched_id = None; match_source = None

            # ─── Layer 1 — phone match against leads.current_phone ───
            for lead in leads:
                lp = lead.get("current_phone") or ""
                if lp and phone_matches(lp, phone):
                    matched_id = lead["id"]; match_source = "L1:phone_match"; break

            # ─── Layer 2 — internal_id_map (instant, persistent) ───
            if not matched_id:
                mapped = get_lead_by_internal_id(phone)
                if mapped:
                    matched_id = mapped["id"]; match_source = "L2:internal_id_map"

            # ─── Layer 3 — pending reply → auto-learn (ONLY when unambiguous) ───
            # Auto-claim an unmapped LID when EXACTLY ONE lead was contacted
            # within the last L3_AUTOCLAIM_WINDOW_HOURS (24h). The wider
            # PENDING_REPLY_TTL_HOURS (72h) still keeps them "pending" for
            # Layer 4 fallback purposes, but auto-claiming is gated more
            # strictly to avoid cross-assignment when many cold outreaches
            # are sent in batches.
            if not matched_id:
                recent = _pending_within(L3_AUTOCLAIM_WINDOW_HOURS)
                if len(recent) == 1:
                    candidate = recent[0]
                    matched_id = candidate["id"]
                    p_phone = candidate.get("current_phone") or ""
                    map_internal_id(phone, matched_id, p_phone, "auto")
                    match_source = "L3:pending_single_24h"
                # len(recent) > 1 → ambiguous, fall through to Layer 4.

            # ─── Layer 4 — context fallback (LAST RESORT, confidence-guarded) ───
            # Use the most-recently-contacted lead, BUT:
            #   - Try to confirm via contact_nodes (any phone in lead's chain
            #     matches the incoming phone, even via LID pattern).
            #   - If we cannot confidently associate the incoming phone to the
            #     lead's known contacts, save the chat tentatively to the most
            #     active lead BUT DO NOT write a permanent internal_id_map
            #     entry. This way, future messages get a fresh chance to match
            #     correctly via Layers 1-3 instead of being locked into a wrong
            #     guess.
            if not matched_id:
                active = [l for l in leads if l.get("last_contact")]
                if active:
                    active.sort(key=lambda l: l["last_contact"] or "", reverse=True)
                    candidate_lead = active[0]
                    candidate_id = candidate_lead["id"]
                    # Confidence check: does the incoming phone appear in this
                    # lead's contact_nodes, OR is there an active pending reply
                    # for this specific lead?
                    pending = get_active_pending()
                    in_pending_for_candidate = any(
                        entry["lead_id"] == candidate_id and phone_matches(p_phone, phone)
                        for p_phone, entry in pending.items()
                    )
                    try:
                        nodes = list_contact_nodes(candidate_id)
                    except Exception:
                        nodes = []
                    in_contact_nodes = any(
                        phone_matches(node.get("phone") or "", phone) for node in nodes
                    )
                    if in_pending_for_candidate or in_contact_nodes:
                        # Confident — write permanent mapping
                        matched_id = candidate_id
                        lp = candidate_lead.get("current_phone") or ""
                        map_internal_id(phone, matched_id, lp, "auto")
                        match_source = "L4:fallback_confident"
                    else:
                        # LOW CONFIDENCE — DO NOT save this chat. Saving would
                        # attach the message to the wrong lead (Fix 1 forces
                        # contact_phone = lead.current_phone, which makes the
                        # message visible in the wrong lead's chat room). Better
                        # to skip and log a warning so the user can manually
                        # claim it via UI (future feature) or forward from WA.
                        # This prevents the "pesannya masuk ke chat lead salah" bug.
                        _log_event("[WhatsApp]",
                            f"⚠ Unclaimed incoming from {phone}: \"{body[:50]}\" — could not confidently match any lead. Skipped (manual review needed).")
                        # matched_id stays None → the `if matched_id:` block below skips save

            if matched_id:
                contact = phone
                _db = sqlite3.connect(os.path.join(os.path.dirname(os.path.dirname(__file__)), os.getenv("CRM_DB_PATH", "crm.db")))
                _db.row_factory = sqlite3.Row
                _row = _db.execute("SELECT lead_phone FROM internal_id_map WHERE internal_id=? AND lead_phone!=''", (phone,)).fetchone()
                _db.close()
                if _row and _row["lead_phone"]:
                    contact = _row["lead_phone"]
                else:
                    # LID belum mapped → pakai lead.current_phone supaya FE chat
                    # room filter (which matches contact_phone = lead.current_phone)
                    # still surfaces this message. Saving the raw LID would hide
                    # the chat from the room. Trade-off: not accurate for multi-
                    # contact leads, but better than "missing in chat room".
                    matched_lead = next((l for l in leads if l["id"] == matched_id), None)
                    if matched_lead and matched_lead.get("current_phone"):
                        contact = matched_lead["current_phone"]
                chat = add_chat(matched_id, body, is_outgoing=False, sent_wa=True, contact_phone=contact)
                _log_event("[WhatsApp]", f"Incoming from {phone} -> lead #{matched_id} [{match_source}]: {body[:60]}")
                chat_dict = dict(chat)
                saved.append({"lead_id": matched_id, "chat": chat_dict})
                # Broadcast to all connected WebSocket clients for real-time UI update.
                await manager.broadcast({
                    "type": "incoming",
                    "lead_id": matched_id,
                    "chat": chat_dict,
                })
        return saved
    except Exception as e:
        _log_event("[API]", f"process_incoming_once error: {e}")
        return []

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
    """All-time funnel stats (see db.overall_funnel_stats) for the top-of-page
    summary strip — distinct from the weekly kanban roll-up below it."""
    return overall_funnel_stats()

@app.get("/api/sales-reports/analytics")
def get_sales_analytics(_: dict = Depends(current_user)):
    """Conversion Analytics page: all-time funnel + rejection reasons + the
    per-period outcome trend (one point per saved weekly period)."""
    return {
        "funnel": overall_funnel_stats(),
        "rejection_reasons": rejection_reasons_breakdown(),
        "rejected_leads": rejected_leads_list(),
        "bucket_leads": funnel_leads_by_bucket(),
        "weekly": weekly_conversion_trend(),
    }

class RejectReasonUpdate(BaseModel):
    reasons: list[str]

@app.post("/api/leads/{lead_id}/reject-reason")
def edit_reject_reason(lead_id: int, data: RejectReasonUpdate, _: dict = Depends(current_user)):
    """Correct/backfill the reason(s) on a lead that's already classified
    rejected (e.g. old rejections logged before reason-capture existed, or a
    lead that now has more than one reason to record)."""
    if not update_rejection_reasons(lead_id, data.reasons):
        raise HTTPException(400, "At least one reason is required, or this lead has no rejection activity to edit")
    return {"ok": True}

class RejectNotesUpdate(BaseModel):
    notes: str

@app.post("/api/leads/{lead_id}/reject-notes")
def edit_reject_notes(lead_id: int, data: RejectNotesUpdate, _: dict = Depends(current_user)):
    """Free-text notes on a lead's rejection — separate from the structured
    reason list, for anything that doesn't fit a preset reason."""
    if not update_rejection_notes(lead_id, data.notes):
        raise HTTPException(404, "This lead has no rejection activity to edit")
    return {"ok": True}

@app.get("/api/settings/rejection-reasons")
def get_reject_reasons(_: dict = Depends(current_user)):
    """The preset options offered when rejecting a lead — user-editable from
    the Conversion Analytics page (see set_reject_reasons below)."""
    return {"reasons": get_rejection_reasons()}

@app.post("/api/settings/rejection-reasons")
def set_reject_reasons(data: RejectionReasonsUpdate, _: dict = Depends(current_user)):
    return {"reasons": set_rejection_reasons(data.reasons, data.renames)}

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

# ── WebSocket endpoint (uses manager defined above, near process_incoming_once) ───

@app.websocket("/ws/incoming")
async def ws_incoming(ws: WebSocket):
    """WebSocket endpoint for real-time incoming message push.
    Auth: token passed as ?token=... query param (browsers can't set WS headers).
    This endpoint does NOT poll or match messages — that logic lives solely in
    process_incoming_once() (driven by the background poller in lifespan()).
    This endpoint only:
      1. Accepts and registers the connection
      2. Sends a ping heartbeat every 30s to keep the socket alive through
         proxies / idle timeouts (no client-side reconnect logic needed)
      3. Stays open until client disconnects
    Broadcasts are initiated by process_incoming_once() after a chat is saved.
    """
    if not auth.verify_token(ws.query_params.get("token") or ""):
        await ws.close(code=1008)  # policy violation — unauthenticated
        return
    await manager.connect(ws)
    try:
        while True:
            await asyncio.sleep(30)
            try:
                await ws.send_json({"type": "ping", "ts": datetime.now().isoformat()})
            except Exception:
                break  # socket dead, exit loop -> disconnect below
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(ws)

# ── Run ─────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8603)
