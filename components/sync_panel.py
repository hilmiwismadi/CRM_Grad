import streamlit as st
from sync_service import sync_scraper_to_crm
from db import get_last_sync


def render_sync_panel():
    st.markdown("### 🔄 Sync")
    last_sync = get_last_sync()

    if last_sync:
        st.caption(
            f"Last sync: {last_sync['synced_at'][:19]} — "
            f"{last_sync['posts_imported']} imported, "
            f"{last_sync['posts_skipped']} skipped, "
            f"{last_sync['posts_no_phone']} no phone"
        )
    else:
        st.caption("No sync yet.")

    if st.button("🔁 Sync from Scraper", use_container_width=True, type="primary"):
        with st.spinner("Syncing leads from scraper.db..."):
            result = sync_scraper_to_crm()

        if "error" in result and result["error"]:
            st.error(f"Sync failed: {result['error']}")
        else:
            st.success(
                f"✅ Synced! {result['imported']} new leads imported, "
                f"{result['skipped']} already exist, "
                f"{result['no_phone']} no phone (out of {result['total']} posts)"
            )
            st.rerun()
