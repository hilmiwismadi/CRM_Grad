import streamlit as st
from db import update_lead


def render_lead_detail_panel(lead: dict) -> dict:
    """Render lead info with editable fields. Returns updated lead dict."""
    lead_id = lead["id"]

    from components.lead_table import PIPELINE_STAGES, STAGE_EMOJI

    current_stage = lead["pipeline_stage"]
    stage_idx = PIPELINE_STAGES.index(current_stage) if current_stage in PIPELINE_STAGES else 0

    new_stage = st.selectbox(
        "Pipeline Stage",
        PIPELINE_STAGES,
        index=stage_idx,
        format_func=lambda s: f"{STAGE_EMOJI.get(s, '')} {s.replace('_', ' ').title()}",
        key=f"stage_{lead_id}",
    )
    if new_stage != current_stage:
        update_lead(lead_id, {"pipeline_stage": new_stage})
        st.rerun()

    with st.expander("📝 Lead Details", expanded=True):
        col_a, col_b = st.columns(2)
        with col_a:
            st.text_input("Event Title", lead.get("event_title", ""), key=f"title_{lead_id}", disabled=True)
            new_phone = st.text_input("Current Phone", lead.get("current_phone", "") or "", key=f"phone_{lead_id}")
            st.text_input("Location", lead.get("location", "") or "", key=f"loc_{lead_id}", disabled=True)
        with col_b:
            st.text_input("Organizer", lead.get("event_organizer", ""), key=f"org_{lead_id}", disabled=True)
            new_name = st.text_input("Current Name", lead.get("current_name", "") or "", key=f"name_{lead_id}")
            st.text_input("Timeline", lead.get("timeline_str", "") or "", key=f"tl_{lead_id}", disabled=True)

        new_notes = st.text_area("Notes", lead.get("notes", "") or "", key=f"notes_{lead_id}")

        col_save, _ = st.columns([1, 3])
        with col_save:
            if st.button("💾 Save Changes", key=f"save_{lead_id}"):
                update_lead(lead_id, {
                    "current_phone": new_phone,
                    "current_name": new_name,
                    "notes": new_notes,
                })
                st.success("Saved!")
                st.rerun()

    return lead
