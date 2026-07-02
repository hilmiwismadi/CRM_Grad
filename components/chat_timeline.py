import streamlit as st
from db import list_chats


def render_chat_timeline(lead_id: int):
    chats = list_chats(lead_id)
    if not chats:
        st.info("No chat history yet. Use the composer below to start a conversation.")
        return

    for chat in chats:
        direction = "→ Sent" if chat["is_outgoing"] else "← Received"
        role = "user" if chat["is_outgoing"] else "assistant"
        flags = []
        if chat.get("is_llm_generated"):
            flags.append("🤖 LLM")
        if chat.get("sent_via_wa"):
            flags.append("📱 WA")
        template = chat.get("template_id") or ""
        if template:
            flags.append(f"📋 {template}")

        with st.chat_message(role):
            meta_parts = [chat["timestamp"][:19], direction]
            if flags:
                meta_parts.append(" ".join(flags))
            st.caption(" | ".join(meta_parts))
            st.write(chat["message"])
