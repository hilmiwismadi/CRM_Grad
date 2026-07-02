import streamlit as st
import pandas as pd
from db import list_leads

PIPELINE_STAGES = [
    "LEAD", "FIRST_CONTACT", "CONTACT_HUNT", "NEGOTIATION",
    "PORTFOLIO_SENT", "MEETING_SETUP", "DEAL",
    "GHOSTED", "REJECTED", "NEXT_YEAR",
]

STAGE_EMOJI = {
    "LEAD": "🔵",
    "FIRST_CONTACT": "🟡",
    "CONTACT_HUNT": "🟠",
    "NEGOTIATION": "🟣",
    "PORTFOLIO_SENT": "🔷",
    "MEETING_SETUP": "🟢",
    "DEAL": "✅",
    "GHOSTED": "⚫",
    "REJECTED": "🔴",
    "NEXT_YEAR": "⚪",
}


def render_lead_table():
    st.markdown("### 📋 Leads")

    col1, col2, col3 = st.columns([2, 2, 1])
    with col1:
        search = st.text_input(
            "Search",
            placeholder="event title, organizer, phone...",
            key="lead_search",
            label_visibility="collapsed",
        )
    with col2:
        stage_filter = st.selectbox(
            "Filter Stage",
            ["ALL"] + PIPELINE_STAGES,
            format_func=lambda s: (
                f"{STAGE_EMOJI.get(s, '')} {s.replace('_', ' ').title()}"
                if s != "ALL" else "All Stages"
            ),
            key="stage_filter",
            label_visibility="collapsed",
        )
    with col3:
        if st.button("🔄 Refresh", use_container_width=True):
            st.rerun()

    stage = None if stage_filter == "ALL" else stage_filter
    leads = list_leads(stage=stage, search=search or None)

    if not leads:
        st.info("No leads found. Click 'Sync from Scraper' in the sidebar to import leads.")
        return [], None

    # ── Select lead: prominent radio-style picker ──
    st.markdown("---")
    st.markdown("### 🎯 Pilih Lead untuk Chat")

    # Compact option labels: [ID] Event Name
    option_map = {}
    for l in leads:
        stage_emoji = STAGE_EMOJI.get(l["pipeline_stage"], "")
        phone = l.get("current_phone", "") or "no phone"
        label = f"{stage_emoji} {l['event_title'][:45]}  |  {phone}"
        option_map[label] = l["id"]

    selected_label = st.selectbox(
        "Pilih lead untuk membuka detail & chat:",
        options=list(option_map.keys()),
        index=None,
        placeholder="🔍 Cari dan pilih lead...",
        key="lead_selector",
    )

    selected_lead = None
    if selected_label:
        lead_id = option_map[selected_label]
        selected_lead = next((l for l in leads if l["id"] == lead_id), None)

    # ── Dataframe for browsing ──
    with st.expander("📊 Browse All Leads (Table)", expanded=False):
        df = pd.DataFrame(leads)
        display_cols = ["id", "event_title", "event_organizer", "current_phone", "pipeline_stage", "timeline_str"]
        available_cols = [c for c in display_cols if c in df.columns]
        display_df = df[available_cols].copy()

        if "pipeline_stage" in display_df.columns:
            display_df["stage_display"] = display_df["pipeline_stage"].apply(
                lambda s: f"{STAGE_EMOJI.get(s, '')} {s.replace('_', ' ').title()}"
            )

        st.dataframe(
            display_df,
            column_config={
                "id": st.column_config.TextColumn("ID", width="small"),
                "event_title": st.column_config.TextColumn("Event", width="medium"),
                "event_organizer": st.column_config.TextColumn("Organizer", width="medium"),
                "current_phone": st.column_config.TextColumn("Phone", width="small"),
                "stage_display": st.column_config.TextColumn("Stage", width="small"),
                "pipeline_stage": None,
                "timeline_str": st.column_config.TextColumn("Timeline", width="medium"),
            },
            hide_index=True,
            width="stretch",
            height=400,
        )

    return leads, selected_lead
