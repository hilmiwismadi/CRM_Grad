import streamlit as st
from db import list_contact_nodes, add_contact_node, delete_contact_node


def render_contact_chain_view(lead_id: int):
    """Render contact chain tree with add/delete functionality."""
    nodes = list_contact_nodes(lead_id)

    if not nodes:
        st.info("Empty contact chain. Add the first contact below.")

    for node in nodes:
        indent = ""
        if node.get("parent_id"):
            indent = "    └─ "
        first = " [1st Hand]" if node["is_first_hand"] else ""
        role_str = f" ({node['role']})" if node.get("role") else ""
        year_str = f" [{node.get('year', '')}]" if node.get("year") else ""
        name_display = node.get("name") or node["phone"]
        st.write(f"{indent}📱 **{name_display}**{role_str}{year_str}{first}")
        st.caption(f"    {node['phone']}")

    with st.form(f"add_contact_{lead_id}"):
        st.write("**Add new contact to chain:**")
        col_a, col_b = st.columns(2)
        with col_a:
            phone = st.text_input("Phone *", placeholder="08xxx...", key=f"cc_phone_{lead_id}")
            name = st.text_input("Name", key=f"cc_name_{lead_id}")
        with col_b:
            role = st.selectbox(
                "Role",
                ["", "panitia_lalu", "ketua_now", "divisi_sponsor", "koordinator_acara", "lainnya"],
                key=f"cc_role_{lead_id}",
            )
            year = st.number_input("Year", min_value=2020, max_value=2030, value=2026, key=f"cc_year_{lead_id}")
        is_first = st.checkbox("Is 1st Hand Contact?", key=f"cc_first_{lead_id}")

        if st.form_submit_button("➕ Add to Chain"):
            if phone:
                add_contact_node(lead_id, phone, name=name or None, role=role or None,
                                 year=year, is_first_hand=is_first)
                st.rerun()
