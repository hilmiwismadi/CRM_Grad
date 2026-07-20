import streamlit as st
from db import list_templates, add_chat, update_lead
from llm_service import generate_reply
from wa_client import send_wa_message, get_wa_status, check_wa_number


def render_chat_composer(lead: dict):
    """Template selector + LLM generate + edit + send via WA."""
    lead_id = lead["id"]
    st.markdown("---")
    st.subheader("📝 Compose Message")

    prefix = f"composer_{lead_id}"
    templates = list_templates()
    categories = sorted(set(t["category"] for t in templates))

    col_tpl, col_gen = st.columns([2, 1])
    with col_tpl:
        category = st.selectbox(
            "Template Category",
            categories,
            format_func=lambda c: c.replace("_", " ").title(),
            key=f"{prefix}_cat",
            label_visibility="collapsed",
        )
    with col_gen:
        gen_clicked = st.button("🤖 Generate with LLM", key=f"{prefix}_gen", use_container_width=True)

    category_templates = [t for t in templates if t["category"] == category]
    template_names = [t["name"] for t in category_templates]

    selected_name = st.selectbox(
        "Template",
        template_names,
        key=f"{prefix}_tpl",
    )
    selected_template = next(t for t in category_templates if t["name"] == selected_name)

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
            default = _get_var_default(var, lead)
            with cols[i]:
                var_values[var] = st.text_input(var, value=default, key=f"{prefix}_var_{var}")

    filled_message = selected_template["message"]
    for var, val in var_values.items():
        filled_message = filled_message.replace(f"{{{var}}}", val)

    if gen_clicked:
        with st.spinner("Generating reply with LLM..."):
            lead_context = {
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
            from db import list_chats
            chat_history = list_chats(lead_id)
            llm_msg = generate_reply(
                template_message=filled_message,
                llm_context=selected_template.get("llm_context", ""),
                lead_context=lead_context,
                chat_history=chat_history,
            )
            st.session_state[f"{prefix}_edited"] = llm_msg
            st.rerun()

    edited_key = f"{prefix}_edited"
    if edited_key not in st.session_state:
        st.session_state[edited_key] = filled_message

    final_message = st.text_area(
        "Message",
        value=st.session_state[edited_key],
        height=120,
        key=f"{prefix}_msg",
    )

    col_send1, col_send2, _ = st.columns([1, 1, 2])
    phone = lead.get("current_phone", "") or ""

    with col_send1:
        if st.button("💾 Save Draft", key=f"{prefix}_draft", use_container_width=True):
            if final_message.strip():
                add_chat(lead_id, final_message.strip(), is_outgoing=True, is_llm=True,
                         sent_wa=False, template_id=selected_template.get("name"))
                update_lead(lead_id, {"last_contact": __import__("datetime").datetime.now().isoformat()})
                st.success("Draft saved!")
                st.rerun()

    with col_send2:
        wa_ready = get_wa_status().get("state") == "ready"
        if not wa_ready:
            st.warning("WhatsApp not connected")

        send_disabled = not final_message.strip() or not phone
        confirm_key = f"{prefix}_cold_confirmed"

        # Two-step send with cold-contact pre-check:
        # Step 1: user clicks Send → we run /api/wa/check. If number is invalid OR
        #         cold (no prior reply), we surface a warning and ask for a second
        #         confirmation click. This prevents burning cold-outreach quota
        #         on bad numbers and makes the WA rate-limit risk visible.
        if st.button("📤 Send via WhatsApp", key=f"{prefix}_send",
                     disabled=send_disabled, use_container_width=True):
            with st.spinner("Checking number..."):
                check = check_wa_number(phone)
            if not check.get("registered"):
                st.error(f"❌ Not on WhatsApp: {check.get('error') or check.get('warning') or 'number invalid'}")
            elif check.get("is_cold"):
                # Gate: require explicit confirmation for cold contacts.
                st.session_state[confirm_key] = True
                st.session_state[f"{prefix}_cold_warn"] = check.get("warning", "Cold contact — confirm send?")
            else:
                # Warm contact — send immediately.
                st.session_state[confirm_key] = False
                _do_send_wa(lead_id, phone, final_message.strip(), gen_clicked,
                            selected_template.get("name"), prefix)

        # Render the cold-contact confirmation UI if gated.
        if st.session_state.get(confirm_key):
            st.warning(st.session_state.get(f"{prefix}_cold_warn", "Cold contact — confirm send?"))
            cc1, cc2 = st.columns(2)
            with cc1:
                if st.button("✅ Send anyway", key=f"{prefix}_cold_yes", use_container_width=True):
                    st.session_state[confirm_key] = False
                    _do_send_wa(lead_id, phone, final_message.strip(), gen_clicked,
                                selected_template.get("name"), prefix)
            with cc2:
                if st.button("Cancel", key=f"{prefix}_cold_no", use_container_width=True):
                    st.session_state[confirm_key] = False
                    st.rerun()


def _do_send_wa(lead_id: int, phone: str, message: str, is_llm: bool,
                template_id: str, prefix: str):
    """Execute the WA send + DB write + UI feedback. Shared by warm-send and
    cold-confirm paths so the post-send logic stays in one place."""
    with st.spinner("Sending..."):
        result = send_wa_message(phone, message)
    if result.get("success"):
        add_chat(lead_id, message, is_outgoing=True,
                 is_llm=is_llm, sent_wa=True, template_id=template_id)
        update_lead(lead_id, {"last_contact": __import__("datetime").datetime.now().isoformat()})
        # Register pending reply expectation (Layer 2 matching)
        try:
            from app import register_outgoing
            register_outgoing(phone, lead_id)
        except Exception:
            pass
        ack = result.get("ack")
        ack_label = {1: "sent", 2: "delivered", 3: "read"}.get(ack, "")
        st.success(f"Sent via WhatsApp! {f'({ack_label})' if ack_label else ''}")
        st.rerun()
    else:
        err = result.get("error") or result.get("detail") or "Unknown error"
        # Common case: ack=-1 means WA rejected (often cold-outreach rate-limit).
        if result.get("ack") == -1:
            st.error(
                "❌ WhatsApp rejected the message (ack=-1). This usually means your "
                "account is rate-limited from cold outreach — try again in 24-48h, "
                f"or message this contact from your phone. Detail: {err}"
            )
        else:
            st.error(f"Send failed: {err}")


def _get_var_default(var: str, lead: dict) -> str:
    mapping = {
        "event_title": lead.get("event_title", ""),
        "event_year": _extract_year(lead.get("timeline_str", "")) or lead.get("location", ""),
        "prev_contact_name": lead.get("current_name", ""),
        "prev_name": lead.get("current_name", ""),
    }
    return mapping.get(var, "")


def _extract_year(timeline_str: str) -> str:
    import re
    if not timeline_str:
        return ""
    years = re.findall(r"20\d{2}", timeline_str)
    return years[0] if years else ""
