"""
Chat Page — WhatsApp-Web Style CRM Dashboard
Functional: real data from crm.db + WhatsApp + LLM
Redundant design — leaves / (app.py) untouched as fallback.
"""
import streamlit as st
from dotenv import load_dotenv

load_dotenv()

st.set_page_config(
    page_title="Chat — Roetix CRM",
    page_icon="💬",
    layout="wide",
    initial_sidebar_state="collapsed",
)

# ── Load CSS ────────────────────────────────────────────
import os
css_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "assets", "mockup.css")
with open(css_path, encoding="utf-8") as f:
    st.markdown(f"<style>{f.read()}</style>", unsafe_allow_html=True)

# ── Imports ──────────────────────────────────────────────
from datetime import datetime, timedelta
from db import (
    init_db, get_lead, update_lead, list_chats, add_chat,
    list_leads, list_templates, list_contact_nodes, add_contact_node,
)
from seed_templates import seed_templates
from wa_client import get_wa_status, poll_incoming, phone_matches, send_wa_message
from llm_service import generate_reply
from sync_service import sync_scraper_to_crm
from db import get_last_sync, get_lead_by_internal_id, map_internal_id

# ── Constants ────────────────────────────────────────────
PIPELINE_STAGES = [
    "LEAD", "FIRST_CONTACT", "CONTACT_HUNT", "NEGOTIATION",
    "PORTFOLIO_SENT", "MEETING_SETUP", "DEAL",
    "GHOSTED", "REJECTED", "NEXT_YEAR",
]

STAGE_EMOJI = {
    "LEAD": "🔵", "FIRST_CONTACT": "🟡", "CONTACT_HUNT": "🟠",
    "NEGOTIATION": "🟣", "PORTFOLIO_SENT": "🔷",
    "MEETING_SETUP": "🟢", "DEAL": "✅",
    "GHOSTED": "⚫", "REJECTED": "🔴", "NEXT_YEAR": "⚪",
}

ACTIVE_STAGES = {"LEAD", "FIRST_CONTACT", "CONTACT_HUNT", "NEGOTIATION",
                 "PORTFOLIO_SENT", "MEETING_SETUP"}


# ── Incoming Sync ────────────────────────────────────────

def sync_incoming():
    """Multi-layer incoming WhatsApp matching (same as app.py)."""
    last_id = st.session_state.get("wa_last_msg_id", 0)
    result = poll_incoming(last_id)
    if not result.get("messages"):
        return

    leads = list_leads(limit=9999)
    pending = st.session_state.get("_wa_pending_reply", {})
    now = datetime.now()

    for msg in result["messages"]:
        wa_phone = msg["phoneNumber"]
        matched_lead_id = None

        for lead in leads:
            lp = lead.get("current_phone") or ""
            if lp and phone_matches(lp, wa_phone):
                matched_lead_id = lead["id"]
                break

        if not matched_lead_id:
            mapped = get_lead_by_internal_id(wa_phone)
            if mapped:
                matched_lead_id = mapped["id"]

        if not matched_lead_id:
            active_pending = {}
            for phone, entry in pending.items():
                until = datetime.fromisoformat(entry["until"]) if isinstance(entry["until"], str) else entry["until"]
                if until > now:
                    active_pending[phone] = entry
            if len(active_pending) == 1:
                phone, entry = next(iter(active_pending.items()))
                matched_lead_id = entry["lead_id"]
                map_internal_id(wa_phone, matched_lead_id, phone, "auto")
            elif len(active_pending) > 1:
                for phone, entry in active_pending.items():
                    if phone_matches(phone, wa_phone):
                        matched_lead_id = entry["lead_id"]
                        map_internal_id(wa_phone, matched_lead_id, phone, "auto")
                        break
            st.session_state["_wa_pending_reply"] = active_pending

        if not matched_lead_id:
            active_leads = [l for l in leads if l.get("last_contact")]
            if active_leads:
                active_leads.sort(key=lambda l: l["last_contact"] or "", reverse=True)
                matched_lead_id = active_leads[0]["id"]

        if matched_lead_id:
            add_chat(matched_lead_id, msg["body"], is_outgoing=False, sent_wa=True)

    st.session_state["wa_last_msg_id"] = result["lastId"]


def register_outgoing_pending(lead_phone: str, lead_id: int):
    """Register outgoing message expectation for Layer 3 matching."""
    pending = st.session_state.get("_wa_pending_reply", {})
    pending[lead_phone] = {
        "lead_id": lead_id,
        "until": (datetime.now() + timedelta(minutes=5)).isoformat(),
    }
    if len(pending) > 20:
        oldest = sorted(pending.items(), key=lambda x: x[1]["until"])[0][0]
        del pending[oldest]
    st.session_state["_wa_pending_reply"] = pending


# ── Helpers ──────────────────────────────────────────────

def _stage_avatar_class(stage):
    return {
        "LEAD": "lead", "FIRST_CONTACT": "contact", "CONTACT_HUNT": "contact",
        "NEGOTIATION": "negotiation", "PORTFOLIO_SENT": "negotiation",
        "MEETING_SETUP": "deal", "DEAL": "deal",
        "GHOSTED": "ghosted", "REJECTED": "rejected", "NEXT_YEAR": "ghosted",
    }.get(stage, "lead")


def _get_last_chat(leads):
    """For each lead, get the last chat message for preview."""
    import sqlite3
    from dotenv import load_dotenv
    load_dotenv()
    db_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), os.getenv("CRM_DB_PATH", "crm.db"))
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    placeholders = ",".join("?" for _ in leads)
    rows = conn.execute(f"""
        SELECT lc.* FROM lead_chats lc
        INNER JOIN (
            SELECT lead_id, MAX(id) as max_id FROM lead_chats
            WHERE lead_id IN ({placeholders})
            GROUP BY lead_id
        ) latest ON lc.id = latest.max_id
    """, [l["id"] for l in leads]).fetchall()
    conn.close()
    return {r["lead_id"]: dict(r) for r in rows}


def _count_unread(lead_id, last_chat, last_seen):
    """Count incoming chats since last viewed."""
    if not last_chat:
        return 0
    last_seen_id = last_seen.get(lead_id, 0)
    import sqlite3
    from dotenv import load_dotenv
    load_dotenv()
    db_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), os.getenv("CRM_DB_PATH", "crm.db"))
    conn = sqlite3.connect(db_path)
    count = conn.execute(
        "SELECT COUNT(*) FROM lead_chats WHERE lead_id=? AND is_outgoing=0 AND id > ?",
        (lead_id, last_seen_id),
    ).fetchone()[0]
    conn.close()
    return count


def _fmt_time(ts_str):
    if not ts_str:
        return ""
    try:
        dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00").split("+")[0].split(".")[0])
    except (ValueError, TypeError):
        return ts_str[:16] if ts_str else ""
    now = datetime.now()
    if dt.date() == now.date():
        return dt.strftime("%H:%M")
    elif dt.date() == (now - timedelta(days=1)).date():
        return "Yesterday"
    elif dt.year == now.year:
        return dt.strftime("%d %b")
    return dt.strftime("%d/%m/%Y")


def _fmt_date_header(ts_str):
    if not ts_str:
        return ""
    try:
        dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00").split("+")[0].split(".")[0])
    except (ValueError, TypeError):
        return ""
    now = datetime.now()
    if dt.date() == now.date():
        return "Today"
    elif dt.date() == (now - timedelta(days=1)).date():
        return "Yesterday"
    return dt.strftime("%d %B %Y")


def _extract_year(timeline_str):
    import re
    if not timeline_str:
        return ""
    years = re.findall(r"20\d{2}", timeline_str)
    return years[0] if years else ""


# ── HTML Builders ────────────────────────────────────────

def build_conv_list(leads, last_chats, selected_id, last_seen, tab, search):
    """Build conversation list HTML."""
    if search:
        s = search.lower()
        leads = [l for l in leads if s in (l.get("event_title") or "").lower()
                 or s in (l.get("event_organizer") or "").lower()
                 or s in (l.get("current_phone") or "").lower()]

    if tab == "unread":
        leads = [l for l in leads if _count_unread(l["id"], last_chats.get(l["id"]), last_seen) > 0]
    elif tab == "needs_reply":
        leads = [l for l in leads
                 if last_chats.get(l["id"]) and last_chats[l["id"]]["is_outgoing"] == 0
                 and l["pipeline_stage"] in ACTIVE_STAGES]
    elif tab == "active":
        leads = [l for l in leads if l["pipeline_stage"] in ACTIVE_STAGES]

    html = '<div class="left-panel">'
    html += '<div class="left-panel-header">'
    html += '<input class="search-box" id="conv-search" placeholder="🔍 Search event, phone..." value="">'
    html += '</div>'

    tabs = [("ALL", "", len(list_leads(limit=9999))),
            ("UNREAD", "unread", 0),
            ("NEEDS REPLY", "needs_reply", 0),
            ("ACTIVE", "active", 0)]
    html += '<div class="filter-tabs">'
    for label, tval, _ in tabs:
        active = ' active' if tab == tval else ''
        html += f'<a href="?lead={selected_id or ""}&tab={tval}" class="filter-tab{active}">{label}</a>'
    html += '</div>'

    html += '<div class="conv-list">'

    if not leads:
        html += '<div style="padding:20px;text-align:center;color:#667781;font-size:13px;">No leads found.</div>'

    for l in leads:
        lid = l["id"]
        lc = last_chats.get(lid)
        active = ' active' if lid == selected_id else ''
        unread = _count_unread(lid, lc, last_seen)
        unread_cls = ' unread' if unread > 0 else ''

        preview = ""
        time_str = ""
        incoming = False
        if lc:
            preview = lc["message"][:50] + ("..." if len(lc["message"]) > 50 else "")
            time_str = _fmt_time(lc["timestamp"])
            incoming = not lc["is_outgoing"]
        else:
            preview = "Belum ada chat"
            time_str = _fmt_time(l.get("last_contact") or l.get("created_at", ""))

        arrow = "← " if incoming else ""
        incoming_cls = ' incoming' if incoming else ''

        html += f'<a href="?lead={lid}&tab={tab}" class="conv-link"><div class="conv-item{active}{unread_cls}">'
        html += f'<div class="conv-avatar {_stage_avatar_class(l["pipeline_stage"])}">{STAGE_EMOJI.get(l["pipeline_stage"], "⚪")}</div>'
        html += '<div class="conv-info">'
        html += f'<div class="conv-header"><span class="conv-name">{l["event_title"][:35]}</span>'
        html += f'<span class="conv-time">{time_str}</span></div>'
        html += f'<div class="conv-phone">📱 {l.get("current_phone") or "—"}</div>'
        html += '<div class="conv-preview">'
        html += f'<span class="conv-msg{incoming_cls}">{arrow}{preview}</span>'
        if unread > 0:
            html += f'<span class="conv-badge">{unread}</span>'
        html += '</div>'
        html += f'<span class="conv-stage-tag {l["pipeline_stage"]}">{l["pipeline_stage"].replace("_", " ")}</span>'
        html += '</div></div></a>'

    html += '</div></div>'
    return html


def build_chat_bubbles(chats):
    """Build chat bubbles HTML from real data, grouped by date."""
    if not chats:
        return ('<div class="chat-empty-state">'
                '<div class="chat-empty-icon">💬</div>'
                '<div class="chat-empty-text">Start the conversation by composing a message below.</div>'
                '</div>')

    html = ''
    current_date = None

    for chat in chats:
        chat_date = _fmt_date_header(chat["timestamp"])
        if chat_date and chat_date != current_date:
            current_date = chat_date
            html += f'<div class="date-separator"><span>{current_date}</span></div>'

        direction = "outgoing" if chat["is_outgoing"] else "incoming"
        html += f'<div class="chat-msg {direction}">'
        html += f'<div class="chat-bubble">{_escape_html(chat["message"])}</div>'
        html += '<div class="chat-meta">'

        tags = []
        if chat.get("is_llm_generated"):
            tags.append(("llm", "LLM"))
        if chat.get("sent_via_wa"):
            tags.append(("wa", "WA"))
        if chat.get("template_id"):
            tags.append(("tpl", chat["template_id"]))

        if tags:
            html += '<span class="chat-tags">' + "".join(
                f'<span class="chat-tag {cls}">{label}</span>' for cls, label in tags
            ) + '</span>'

        time_str = _fmt_time(chat["timestamp"])
        html += f'<span class="chat-time">{time_str}</span>'
        html += '</div></div>'

    return html


def _escape_html(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\n", "<br>")


# ── Page Init ────────────────────────────────────────────

if "db_initialized" not in st.session_state:
    init_db()
    seed_templates()
    st.session_state.db_initialized = True

sync_incoming()

# ── Session State ────────────────────────────────────────
if "last_seen" not in st.session_state:
    st.session_state.last_seen = {}

# ── Query Params ─────────────────────────────────────────
lead_id_str = st.query_params.get("lead") or ""
lead_id = int(lead_id_str) if lead_id_str and lead_id_str.isdigit() else None
tab = st.query_params.get("tab") or "all"

# ── Data ─────────────────────────────────────────────────
leads = list_leads(order_by="COALESCE(last_contact, created_at) DESC", limit=9999)
selected_lead = get_lead(lead_id) if lead_id else None

if selected_lead:
    latest_chat_id = 0
    chats = list_chats(lead_id)
    if chats:
        latest_chat_id = max(c["id"] for c in chats)
    st.session_state.last_seen[lead_id] = max(
        st.session_state.last_seen.get(lead_id, 0), latest_chat_id
    )

last_chats = _get_last_chat(leads)
last_seen = st.session_state.last_seen

# ── WA Status ────────────────────────────────────────────
wa_status = get_wa_status()
wa_state = wa_status.get("state", "unknown")
wa_ready = wa_state == "ready"

# ── Render Full Page ─────────────────────────────────────

# Topbar
topbar_html = '<div class="topbar">'
topbar_html += '<div class="topbar-logo">📊 Roetix CRM — Cold Chat Pipeline</div>'
topbar_html += '<div class="topbar-status">'
if wa_ready:
    topbar_html += '<span class="dot-green"></span>'
    topbar_html += '<span style="color:#e9edef;font-size:12px;">WA Connected</span>'
else:
    topbar_html += '<span class="dot-red"></span>'
    topbar_html += f'<span style="color:#e9edef;font-size:12px;">WA {wa_state}</span>'
topbar_html += f'<span style="color:#667781;margin:0 8px;">|</span>'
topbar_html += f'<span style="color:#8696a0;font-size:12px;">{len(leads)} Leads</span>'
last_sync_data = get_last_sync()
if last_sync_data:
    topbar_html += f'<span style="color:#e9edef;font-size:12px;margin-left:8px;">🔄 {last_sync_data["synced_at"][:16]}</span>'
topbar_html += '</div></div>'
st.markdown(topbar_html, unsafe_allow_html=True)

# Main grid
col_left, col_right = st.columns([1, 3])

with col_left:
    search = st.text_input(
        "Search", placeholder="🔍 Search event, phone...",
        key="conv_search", label_visibility="collapsed",
    )
    conv_html = build_conv_list(leads, last_chats, lead_id, last_seen, tab, search)
    st.markdown(conv_html, unsafe_allow_html=True)

with col_right:
    if not selected_lead:
        empty_html = ('<div class="chat-empty">'
                      '<div class="chat-empty-icon">📱</div>'
                      '<div class="chat-empty-text">'
                      'Pilih conversation dari daftar di sebelah kiri untuk mulai chat.<br>'
                      '(atau buka <a href="/" style="color:#00a884;">dashboard utama</a>)'
                      '</div></div>')
        st.markdown(empty_html, unsafe_allow_html=True)
    else:
        chats = list_chats(lead_id)

        # Chat header
        stage_cls = _stage_avatar_class(selected_lead["pipeline_stage"])
        emoji = STAGE_EMOJI.get(selected_lead["pipeline_stage"], "⚪")
        st.markdown(f"""
        <div class="chat-header">
            <div class="conv-avatar {stage_cls}" style="width:36px;height:36px;font-size:15px;">{emoji}</div>
            <div class="chat-header-info">
                <div class="chat-header-name">{selected_lead["event_title"]}</div>
                <div class="chat-header-phone">📱 {selected_lead.get("current_phone") or "—"}
                — {selected_lead.get("event_organizer") or ""}</div>
            </div>
            <span class="conv-stage-tag {selected_lead["pipeline_stage"]}">{selected_lead["pipeline_stage"].replace("_", " ")}</span>
        </div>
        """, unsafe_allow_html=True)

        # Chat container
        chat_html = ('<div class="chat-container" id="chat-scroll">'
                     + build_chat_bubbles(chats)
                     + '</div>')
        st.markdown(chat_html, unsafe_allow_html=True)

        # Auto-scroll
        st.components.v1.html("""
        <script>
        setTimeout(function() {
            var el = parent.document.querySelector('#chat-scroll');
            if (el) { el.scrollTop = el.scrollHeight; }
        }, 200);
        </script>
        """, height=0)

        # Composer
        render_composer(selected_lead)

        # Lead info panel (collapsed by default)
        render_lead_info(selected_lead)


# ── Sidebar ──────────────────────────────────────────────
with st.sidebar:
    st.markdown("### 🔄 Sync")
    last_sync = get_last_sync()
    if last_sync:
        st.caption(f"Last: {last_sync['synced_at'][:19]} — "
                   f"{last_sync['posts_imported']} imported, "
                   f"{last_sync['posts_skipped']} skipped")
    else:
        st.caption("No sync yet.")
    if st.button("🔁 Sync from Scraper", use_container_width=True, type="primary"):
        with st.spinner("Syncing..."):
            result = sync_scraper_to_crm()
        if "error" in result and result["error"]:
            st.error(f"Sync failed: {result['error']}")
        else:
            st.success(f"✅ {result['imported']} new, {result['skipped']} skip, "
                       f"{result['no_phone']} no phone")
            st.rerun()

    st.divider()
    st.markdown("### 📱 WhatsApp")
    if wa_ready:
        st.success(f"● Connected ({wa_status.get('whitelistCount', 0)} contacts)")
    elif wa_state == "initializing":
        st.warning("◌ Initializing...")
    elif wa_state == "disconnected":
        st.error("○ Disconnected")
    else:
        st.info(f"Status: {wa_state}")
    if not wa_ready:
        st.markdown("[📷 Scan QR Code](http://localhost:3100/qr)")

    st.divider()
    st.markdown("### 📈 Pipeline")
    stage_counts = {}
    for lead in leads:
        s = lead["pipeline_stage"]
        stage_counts[s] = stage_counts.get(s, 0) + 1
    st.metric("Total Leads", len(leads))
    for stage in PIPELINE_STAGES:
        count = stage_counts.get(stage, 0)
        if count > 0:
            emoji = STAGE_EMOJI.get(stage, "")
            st.text(f"{emoji} {stage.replace('_', ' ').title()}: {count}")


# ═══════════════════════════════════════════════════════════
# Composer (inline — reimplements logic from chat_composer.py)
# ═══════════════════════════════════════════════════════════

def render_composer(lead):
    lead_id = lead["id"]
    prefix = f"chat_cmp_{lead_id}"
    templates = list_templates()
    if not templates:
        st.warning("No templates available. Run seed_templates() first.")
        return

    categories = sorted(set(t["category"] for t in templates))

    col_cat, col_gen = st.columns([2, 1])
    with col_cat:
        category = st.selectbox(
            "Category", categories,
            format_func=lambda c: c.replace("_", " ").title(),
            key=f"{prefix}_cat", label_visibility="collapsed",
        )
    with col_gen:
        gen_clicked = st.button("🤖 Generate with LLM", key=f"{prefix}_gen", use_container_width=True)

    cat_templates = [t for t in templates if t["category"] == category]
    tpl_names = [t["name"] for t in cat_templates]

    selected_name = st.selectbox("Template", tpl_names, key=f"{prefix}_tpl", label_visibility="collapsed")
    selected_template = next(t for t in cat_templates if t["name"] == selected_name)

    variables = selected_template.get("variables", "[]")
    if isinstance(variables, str):
        import json
        try:
            variables = json.loads(variables)
        except (json.JSONDecodeError, TypeError):
            variables = [v.strip() for v in variables.split(",") if v.strip()]

    var_values = {}
    if variables:
        cols = st.columns(len(variables))
        for i, var in enumerate(variables):
            default = {
                "event_title": lead.get("event_title", ""),
                "event_year": _extract_year(lead.get("timeline_str", "")) or lead.get("location", ""),
                "prev_contact_name": lead.get("current_name", ""),
                "prev_name": lead.get("current_name", ""),
            }.get(var, "")
            with cols[i]:
                var_values[var] = st.text_input(var, value=default, key=f"{prefix}_var_{var}")

    filled = selected_template["message"]
    for var, val in var_values.items():
        filled = filled.replace(f"{{{var}}}", val)

    if gen_clicked:
        with st.spinner("Generating reply with LLM..."):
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
            history = list_chats(lead_id)
            llm_msg = generate_reply(
                template_message=filled,
                llm_context=selected_template.get("llm_context", ""),
                lead_context=lead_ctx,
                chat_history=history,
            )
            st.session_state[f"{prefix}_edited"] = llm_msg

    edited_key = f"{prefix}_edited"
    if edited_key not in st.session_state:
        st.session_state[edited_key] = filled

    final_message = st.text_area(
        "Message",
        value=st.session_state[edited_key],
        height=100,
        key=f"{prefix}_msg",
        label_visibility="collapsed",
    )

    phone = lead.get("current_phone", "") or ""
    col_save, col_send, _ = st.columns([1, 1, 2])

    with col_save:
        if st.button("💾 Save Draft", key=f"{prefix}_draft", use_container_width=True):
            if final_message.strip():
                add_chat(lead_id, final_message.strip(), is_outgoing=True, is_llm=True,
                         sent_wa=False, template_id=selected_template.get("name"))
                update_lead(lead_id, {"last_contact": datetime.now().isoformat()})
                st.success("Draft saved!")
                st.rerun()

    with col_send:
        send_disabled = not final_message.strip() or not phone
        if st.button("📤 Send via WhatsApp", key=f"{prefix}_send",
                     disabled=send_disabled, use_container_width=True):
            with st.spinner("Sending..."):
                result = send_wa_message(phone, final_message.strip())
                if result.get("success"):
                    add_chat(lead_id, final_message.strip(), is_outgoing=True,
                             is_llm=gen_clicked, sent_wa=True,
                             template_id=selected_template.get("name"))
                    update_lead(lead_id, {"last_contact": datetime.now().isoformat()})
                    register_outgoing_pending(phone, lead_id)
                    st.success("Sent via WhatsApp!")
                    st.rerun()
                else:
                    st.error(f"Send failed: {result.get('error', 'Unknown')}")


# ═══════════════════════════════════════════════════════════
# Lead Info Panel
# ═══════════════════════════════════════════════════════════

def render_lead_info(lead):
    lead_id = lead["id"]

    with st.expander("📋 Lead Info & Contact Chain", expanded=False):
        current = lead["pipeline_stage"]
        idx = PIPELINE_STAGES.index(current) if current in PIPELINE_STAGES else 0
        fmt = lambda s: f"{STAGE_EMOJI.get(s, '')} {s.replace('_', ' ').title()}"
        new_stage = st.selectbox("Pipeline Stage", PIPELINE_STAGES, index=idx,
                                 format_func=fmt, key=f"chat_stage_{lead_id}")
        if new_stage != current:
            update_lead(lead_id, {"pipeline_stage": new_stage})
            st.rerun()

        col_a, col_b, col_c = st.columns(3)
        with col_a:
            st.text_input("Event Title", lead.get("event_title", ""), key=f"ct_{lead_id}", disabled=True)
            new_phone = st.text_input("Phone", lead.get("current_phone", "") or "", key=f"cp_{lead_id}")
            st.text_input("Location", lead.get("location", "") or "", key=f"cl_{lead_id}", disabled=True)
        with col_b:
            st.text_input("Organizer", lead.get("event_organizer", ""), key=f"co_{lead_id}", disabled=True)
            new_name = st.text_input("Name", lead.get("current_name", "") or "", key=f"cn_{lead_id}")
            st.text_input("Timeline", lead.get("timeline_str", "") or "", key=f"ctl_{lead_id}", disabled=True)
        with col_c:
            new_notes = st.text_area("Notes", lead.get("notes", "") or "", key=f"cnotes_{lead_id}", height=80)

        if st.button("💾 Save Changes", key=f"csave_{lead_id}"):
            update_lead(lead_id, {
                "current_phone": new_phone,
                "current_name": new_name,
                "notes": new_notes,
            })
            st.success("Saved!")
            st.rerun()

        # Contact chain
        st.markdown("---")
        st.markdown("### 📞 Contact Chain")
        nodes = list_contact_nodes(lead_id)
        if not nodes:
            st.info("Empty. Add first contact below.")

        for node in nodes:
            indent = "&nbsp;&nbsp;&nbsp;&nbsp;└─ " if node.get("parent_id") else ""
            first = " **[1st Hand]**" if node["is_first_hand"] else ""
            role = f" ({node['role']})" if node.get("role") else ""
            year = f" [{node.get('year', '')}]" if node.get("year") else ""
            name = node.get("name") or node["phone"]
            st.markdown(f'{indent}📱 **{name}**{role}{year}{first}', unsafe_allow_html=True)
            st.caption(f"    {node['phone']}")

        with st.form(f"add_chain_{lead_id}"):
            st.write("**Add contact:**")
            ca, cb = st.columns(2)
            with ca:
                cc_phone = st.text_input("Phone *", placeholder="08xxx...", key=f"ccc_ph_{lead_id}")
                cc_name = st.text_input("Name", key=f"ccc_nm_{lead_id}")
            with cb:
                cc_role = st.selectbox("Role", ["", "panitia_lalu", "ketua_now", "divisi_sponsor",
                                                "koordinator_acara", "lainnya"], key=f"ccc_rl_{lead_id}")
                cc_year = st.number_input("Year", 2020, 2030, 2026, key=f"ccc_yr_{lead_id}")
            cc_first = st.checkbox("Is 1st Hand Contact?", key=f"ccc_f_{lead_id}")
            if st.form_submit_button("➕ Add to Chain"):
                if cc_phone:
                    add_contact_node(lead_id, cc_phone, name=cc_name or None,
                                     role=cc_role or None, year=cc_year,
                                     is_first_hand=cc_first)
                    st.rerun()
