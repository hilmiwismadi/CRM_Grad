import streamlit as st
from dotenv import load_dotenv

load_dotenv()

st.set_page_config(
    page_title="Roetix CRM Dashboard",
    page_icon="📊",
    layout="wide",
    initial_sidebar_state="expanded",
)

from db import init_db, get_lead, add_chat
from seed_templates import seed_templates
from wa_client import get_wa_status, poll_incoming, phone_matches
from components.sync_panel import render_sync_panel
from components.lead_table import render_lead_table, PIPELINE_STAGES, STAGE_EMOJI
from components.lead_detail_panel import render_lead_detail_panel
from components.contact_chain_view import render_contact_chain_view
from components.chat_timeline import render_chat_timeline
from components.chat_composer import render_chat_composer


def sync_incoming_chats():
    """
    Multi-layer incoming matching strategy:
    
    Layer 1: Phone match (normalize_phone multi-variant)
        → Direct phone number match via 62↔0, last 10/9, strip.
    
    Layer 2: Internal ID mapping (DB persistent)
        → WhatsApp internal ID (256821981900888) mapped via internal_id_map table.
        → Once mapped, ALL future messages from this ID go to the same lead.
    
    Layer 3: Pending reply → auto-learn new mapping
        → When we send WA to a lead, we register "expecting reply".
        → If an UNMAPPED internal ID replies within 5 min, auto-map it.
        → Future replies from this ID now match via Layer 2 instantly.
    
    Layer 4: Context fallback (last_contact)
        → Last resort. Fragile for multi-lead.
    """
    last_id = st.session_state.get("wa_last_msg_id", 0)
    result = poll_incoming(last_id)
    if not result.get("messages"):
        return

    from db import (
        list_leads as _list_leads, add_chat as _add_chat,
        get_lead_by_internal_id, map_internal_id,
    )
    from datetime import datetime, timedelta

    leads = _list_leads(limit=9999)
    pending = st.session_state.get("_wa_pending_reply", {})
    now = datetime.now()

    for msg in result["messages"]:
        wa_phone = msg["phoneNumber"]  # could be internal ID or real number
        matched_lead_id = None
        match_source = None

        # ── Layer 1: Phone match ──
        for lead in leads:
            lp = lead.get("current_phone") or ""
            if lp and phone_matches(lp, wa_phone):
                matched_lead_id = lead["id"]
                match_source = "phone"
                break

        # ── Layer 2: Internal ID mapping ──
        if not matched_lead_id:
            mapped = get_lead_by_internal_id(wa_phone)
            if mapped:
                matched_lead_id = mapped["id"]
                match_source = "internal_id"

        # ── Layer 3: Pending reply → auto-learn ──
        if not matched_lead_id:
            # Check pending replies: which leads we just sent to
            active_pending = {}
            for phone, entry in pending.items():
                if isinstance(entry["until"], str):
                    until = datetime.fromisoformat(entry["until"])
                else:
                    until = entry["until"]
                if until > now:
                    active_pending[phone] = entry

            if len(active_pending) == 1:
                # Only ONE lead with pending reply → safe to auto-map
                phone, entry = next(iter(active_pending.items()))
                matched_lead_id = entry["lead_id"]
                match_source = "pending"
                # Learn the mapping!
                map_internal_id(wa_phone, matched_lead_id, phone, "auto")
                print(f"[CRM] Auto-mapped internal ID {wa_phone} → lead {matched_lead_id}")
            elif len(active_pending) > 1:
                # Multiple pending → can't auto-resolve, try exact phone match within pending
                for phone, entry in active_pending.items():
                    if phone_matches(phone, wa_phone):
                        matched_lead_id = entry["lead_id"]
                        match_source = "pending_exact"
                        map_internal_id(wa_phone, matched_lead_id, phone, "auto")
                        break

            # Clean expired pending entries
            st.session_state["_wa_pending_reply"] = active_pending

        # ── Layer 4: Context fallback ──
        if not matched_lead_id:
            active = [l for l in leads if l.get("last_contact")]
            if active:
                active.sort(key=lambda l: l["last_contact"] or "", reverse=True)
                matched_lead_id = active[0]["id"]
                match_source = "fallback"

        # ── Save to DB ──
        if matched_lead_id:
            _add_chat(matched_lead_id, msg["body"], is_outgoing=False, sent_wa=True)

    st.session_state["wa_last_msg_id"] = result["lastId"]


def register_outgoing(lead_phone: str, lead_id: int):
    """Register that we just sent WA — expecting a reply (for Layer 3 auto-mapping)."""
    from datetime import datetime, timedelta
    pending = st.session_state.get("_wa_pending_reply", {})
    pending[lead_phone] = {
        "lead_id": lead_id,
        "until": (datetime.now() + timedelta(minutes=5)).isoformat(),
    }
    # Keep only last 20 pending entries
    if len(pending) > 20:
        oldest = sorted(pending.items(), key=lambda x: x[1]["until"])[0][0]
        del pending[oldest]
    st.session_state["_wa_pending_reply"] = pending


def main():
    st.title("📊 Roetix CRM — Cold Chat Pipeline")

    if "db_initialized" not in st.session_state:
        init_db()
        seed_templates()
        st.session_state.db_initialized = True

    # ── Sidebar ───────────────────────────────────────────
    with st.sidebar:
        st.header("⚙️ Controls")
        render_sync_panel()

        st.divider()
        st.subheader("📱 WhatsApp")
        wa_status = get_wa_status()
        wa_state = wa_status.get("state", "unknown")
        if wa_state == "ready":
            st.success(f"● Connected ({wa_status.get('whitelistCount', 0)} contacts)")
        elif wa_state == "initializing":
            st.warning("◌ Initializing...")
        elif wa_state == "disconnected":
            st.error("○ Disconnected")
        else:
            st.info(f"Status: {wa_state}")

        if wa_state != "ready":
            st.markdown("[📷 Scan QR Code](http://localhost:3100/qr)")

        st.divider()
        st.markdown("### 📈 Pipeline Summary")

        from db import list_leads
        leads_all = list_leads(limit=9999)
        total = len(leads_all)
        stage_counts = {}
        for lead in leads_all:
            s = lead["pipeline_stage"]
            stage_counts[s] = stage_counts.get(s, 0) + 1

        st.metric("Total Leads", total)
        for stage in PIPELINE_STAGES:
            count = stage_counts.get(stage, 0)
            if count > 0:
                emoji = STAGE_EMOJI.get(stage, "")
                st.text(f"{emoji} {stage.replace('_', ' ').title()}: {count}")

    # ── Main Layout ────────────────────────────────────────
    leads, selected_lead = render_lead_table()

    if selected_lead:
        render_lead_section(selected_lead)


def render_lead_section(lead: dict):
    lead_id = lead["id"]

    sync_incoming_chats()

    col_left, col_right = st.columns([1, 1])

    with col_left:
        render_lead_detail_panel(lead)

    with col_right:
        with st.expander("📞 Contact Chain", expanded=False):
            render_contact_chain_view(lead_id)

        with st.expander("💬 Chat History", expanded=True):
            render_chat_timeline(lead_id)

    render_chat_composer(lead)


if __name__ == "__main__":
    main()
