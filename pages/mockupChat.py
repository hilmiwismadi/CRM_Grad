"""
CRM Dashboard — Mockup Chat View (WhatsApp-Web Style)
Visual-only. Tujuannya membayangkan UX ideal sebelum implementasi.
"""
import streamlit as st

st.set_page_config(
    page_title="Mockup Chat — Roetix CRM",
    page_icon="💬",
    layout="wide",
    initial_sidebar_state="collapsed",
)


def load_css():
    import os
    css_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "assets", "mockup.css")
    with open(css_path, encoding="utf-8") as f:
        st.markdown(f"<style>{f.read()}</style>", unsafe_allow_html=True)


load_css()


def stage_avatar_class(stage):
    return {
        "LEAD": "lead", "FIRST_CONTACT": "contact", "CONTACT_HUNT": "contact",
        "NEGOTIATION": "negotiation", "PORTFOLIO_SENT": "negotiation",
        "MEETING_SETUP": "deal", "DEAL": "deal",
        "GHOSTED": "ghosted", "REJECTED": "rejected", "NEXT_YEAR": "ghosted",
    }.get(stage, "lead")


def stage_emoji(stage):
    return {
        "LEAD": "🔵", "FIRST_CONTACT": "🟡", "CONTACT_HUNT": "🟠",
        "NEGOTIATION": "🟣", "PORTFOLIO_SENT": "🔷",
        "MEETING_SETUP": "🟢", "DEAL": "✅",
        "GHOSTED": "⚫", "REJECTED": "🔴", "NEXT_YEAR": "⚪",
    }.get(stage, "⚪")


conversations = [
    {"id": 1, "name": "IMPACT 2025", "phone": "08223285388", "stage": "FIRST_CONTACT",
     "last_msg": "Iya betul, ini panitianya IMPACT 2025. Ada yang bisa dibantu?", "time": "09:30",
     "incoming": True, "unread": 1},
    {"id": 7, "name": "DEVFEST 3.0", "phone": "08571234567", "stage": "CONTACT_HUNT",
     "last_msg": "Maaf baru balas, ini kontak sponsorship kami ya: 0857...", "time": "10:15",
     "incoming": True, "unread": 2},
    {"id": 15, "name": "KONSER AMAL #1", "phone": "08129876543", "stage": "NEGOTIATION",
     "last_msg": "Siap, kita jadwalkan meeting besok ya kak", "time": "12:45",
     "incoming": False, "unread": 0},
    {"id": 23, "name": "FESTIVAL SENI 2026", "phone": "08771122334", "stage": "PORTFOLIO_SENT",
     "last_msg": "Sudah kami terima portfolionya kak, akan kami review dulu", "time": "Kemarin",
     "incoming": True, "unread": 0},
    {"id": 42, "name": "KAMPUS FAIR 2026", "phone": "08998877665", "stage": "MEETING_SETUP",
     "last_msg": "Meeting pukul 14:00 ya, link gmeet sudah dikirim", "time": "Kemarin",
     "incoming": False, "unread": 0},
    {"id": 56, "name": "MUSIC FEST 2026", "phone": "08219876544", "stage": "GHOSTED",
     "last_msg": "Pendaftaran event IMPACT 2025 menggunakan platform kita", "time": "02 Jul",
     "incoming": False, "unread": 0},
    {"id": 11, "name": "BAZAR KAMPUS", "phone": "08567788990", "stage": "REJECTED",
     "last_msg": "Mohon maaf, kami sudah ada sponsor tetap untuk tahun ini", "time": "28 Jun",
     "incoming": True, "unread": 0},
    {"id": 34, "name": "SEMINAR NASIONAL", "phone": "08112233445", "stage": "DEAL",
     "last_msg": "Dana sudah masuk kak, terima kasih kerjasamanya!", "time": "25 Jun",
     "incoming": True, "unread": 0},
    {"id": 67, "name": "PORSENI 2026", "phone": "08554433221", "stage": "FIRST_CONTACT",
     "last_msg": "Kami dari Roetix tertarik untuk kerja sama dengan event PORSENI 2026", "time": "11:00",
     "incoming": False, "unread": 0},
    {"id": 72, "name": "COMPETITION EXPO", "phone": "08776655443", "stage": "LEAD",
     "last_msg": "Belum ada chat — lead baru dari scraper", "time": "10:45",
     "incoming": False, "unread": 0},
]

chat_messages = [
    ("outgoing", "WA,LLM", "09:28", "Permisi kak, apakah benar ini kontak salah satu panitia dari IMPACT 2025 tahun 2025?"),
    ("incoming", "", "09:30", "Iya betul, ini panitianya IMPACT 2025. Ada yang bisa kami bantu?"),
    ("outgoing", "WA,LLM", "09:31", "Terima kasih kak sudah konfirmasi! Kami dari Roetix — platform registrasi event dan konser. Kami tertarik untuk kerja sama"),
    ("outgoing", "WA,LLM", "09:32", "Apakah kami bisa meminta kontak bagian sponsorship/partnership event IMPACT 2025 ya kak?"),
    ("incoming", "", "09:35", "Oh untuk sponsorship ya? Boleh kak, saya forward dulu ke tim sponsorship kami ya. Nanti saya kabari kontaknya"),
    ("outgoing", "WA,LLM", "09:36", "Baik kak, ditunggu ya. Terima kasih banyak! 🙏"),
    ("incoming", "", "10:15", "Ini kontak tim sponsorship kami ya: Dina (08571234567). Silakan langsung hubungi saja"),
    ("outgoing", "WA,LLM", "10:16", "Siap kak, terima kasih banyak atas bantuannya! Akan langsung kami hubungi 🙏"),
]


def build_html():
    """Build ENTIRE page as ONE HTML string — avoids Streamlit div-wrapping issues."""

    # ── build left panel (conversation list) ──
    left = '<div class="left-panel">'
    left += '<div class="left-panel-header"><input class="search-box" placeholder="🔍 Search event, phone, or message..." value=""></div>'
    left += '<div class="filter-tabs">'
    for i, (label, count) in enumerate([("ALL", 12), ("UNREAD", 2), ("NEEDS REPLY", 3), ("ACTIVE", 7)]):
        active = ' active' if i == 0 else ''
        left += f'<button class="filter-tab{active}">{label}<span class="count">{count}</span></button>'
    left += '</div><div class="conv-list">'
    for i, c in enumerate(conversations):
        active_cls = ' active' if i == 0 else ''
        unread_cls = ' unread' if c["unread"] > 0 else ''
        incoming_cls = ' incoming' if c["incoming"] else ''
        arrow = '← ' if c["incoming"] else ''
        left += f'<div class="conv-item{active_cls}{unread_cls}">'
        left += f'<div class="conv-avatar {stage_avatar_class(c["stage"])}">{stage_emoji(c["stage"])}</div>'
        left += '<div class="conv-info">'
        left += f'<div class="conv-header"><span class="conv-name">{c["name"]}</span><span class="conv-time">{c["time"]}</span></div>'
        left += f'<div class="conv-phone">📱 {c["phone"]}</div>'
        preview = c["last_msg"][:50] + ("..." if len(c["last_msg"]) > 50 else "")
        left += f'<div class="conv-preview"><span class="conv-msg{incoming_cls}">{arrow}{preview}</span>'
        if c["unread"] > 0:
            left += f'<span class="conv-badge">{c["unread"]}</span>'
        left += '</div>'
        left += f'<span class="conv-stage-tag {c["stage"]}">{c["stage"].replace("_", " ")}</span>'
        left += '</div></div>'
    left += '</div></div>'

    # ── build right panel (chat view) ──
    right = '<div class="right-panel"><div class="chat-area">'

    # chat header
    right += '<div class="chat-header">'
    right += '<div class="conv-avatar contact" style="width:36px;height:36px;font-size:15px;">🟡</div>'
    right += '<div class="chat-header-info">'
    right += '<div class="chat-header-name">IMPACT 2025</div>'
    right += '<div class="chat-header-phone">📱 08223285388 — HIMA FTI · Jakarta</div>'
    right += '</div>'
    right += '<span class="conv-stage-tag FIRST_CONTACT" style="font-size:10px;">FIRST CONTACT</span>'
    right += '</div>'

    # chat container
    right += '<div class="chat-container">'
    yesterday = chat_messages[:6]
    today = chat_messages[6:]
    if yesterday:
        right += '<div class="date-separator"><span>Yesterday</span></div>'
    for dir_, tags_str, time, text in yesterday:
        tags = [t for t in tags_str.split(",") if t]
        right += f'<div class="chat-msg {dir_}">'
        right += f'<div class="chat-bubble">{text}</div>'
        right += '<div class="chat-meta">'
        if tags:
            right += '<span class="chat-tags">' + ''.join(f'<span class="chat-tag {t.lower()}">{t}</span>' for t in tags) + '</span>'
        right += f'<span class="chat-time">{time}</span>'
        right += '</div></div>'
    if today:
        right += '<div class="date-separator"><span>Today</span></div>'
    for dir_, tags_str, time, text in today:
        tags = [t for t in tags_str.split(",") if t]
        right += f'<div class="chat-msg {dir_}">'
        right += f'<div class="chat-bubble">{text}</div>'
        right += '<div class="chat-meta">'
        if tags:
            right += '<span class="chat-tags">' + ''.join(f'<span class="chat-tag {t.lower()}">{t}</span>' for t in tags) + '</span>'
        right += f'<span class="chat-time">{time}</span>'
        right += '</div></div>'
    right += '</div>'

    # composer
    right += '<div class="composer">'
    right += '<div class="composer-toolbar">'
    right += '<select class="composer-template">'
    for tpl in ["📋 2B: Contact Hunt", "📋 2B_R: Explain Roetix", "📋 3A: First Hand Intro", "📋 3B: First Hand Pitch", "📋 NEG: Negotiation Follow-Up"]:
        right += f'<option>{tpl}</option>'
    right += '</select>'
    right += '<button class="composer-btn primary">🤖 Generate</button>'
    right += '</div>'
    right += '<textarea class="composer-textarea" placeholder="Ketik pesan atau generate dengan LLM...">Siap kak, terima kasih banyak atas bantuannya! Akan langsung kami hubungi 🙏</textarea>'
    right += '<div class="composer-actions">'
    right += '<button class="composer-btn secondary">💾 Save Draft</button>'
    right += '<button class="composer-btn primary">📤 Send via WhatsApp</button>'
    right += '</div></div>'

    # lead info panel
    right += '<div class="lead-info"><div class="lead-info-grid">'
    right += '<div class="lead-info-item"><span class="lead-info-label">Stage:</span><span class="lead-info-value">🟡 FIRST CONTACT</span></div>'
    right += '<div class="lead-info-item"><span class="lead-info-label">Location:</span><span class="lead-info-value">Jakarta</span></div>'
    right += '<div class="lead-info-item"><span class="lead-info-label">Timeline:</span><span class="lead-info-value">15-17 Nov 2025</span></div>'
    right += '<div class="lead-info-chain"><span class="lead-info-label">📞 Chain:</span>'
    right += '<span class="chain-node">Ranny Mahayu (panitia_lalu) [2025]</span>'
    right += '<span class="chain-arrow">→</span>'
    right += '<span class="chain-node">Ahmad Fauzi (ketua_now) [2025]</span>'
    right += '<span class="chain-arrow">→</span>'
    right += '<span class="chain-node" style="color:#4ade80;">Dina Pratiwi (divisi_sponsor) [2025] — 1st Hand</span>'
    right += '</div></div></div>'

    right += '</div></div>'  # close chat-area, right-panel

    # ── assemble full page ──
    full = '<div class="mockup-banner">⚡ MOCKUP — Visual prototype only — Tidak fungsional — Untuk preview UX redesign</div>'
    full += '<div class="topbar">'
    full += '<div class="topbar-logo">📊 Roetix CRM — Cold Chat Pipeline</div>'
    full += '<div class="topbar-status">'
    full += '<span style="color:#8696a0;font-size:12px;">WA Status</span>'
    full += '<span class="dot-green"></span>'
    full += '<span style="color:#e9edef;font-size:12px;">Connected</span>'
    full += '<span style="color:#667781;margin-left:8px;">|</span>'
    full += '<span style="color:#8696a0;font-size:12px;">12 Leads</span>'
    full += '<span style="color:#e9edef;font-size:12px;margin-left:8px;">🔄 Last sync: 10:30</span>'
    full += '</div></div>'
    full += f'<div class="main-grid">{left}{right}</div>'

    return full


# Render everything as ONE st.markdown block — no Streamlit div interference
st.markdown(build_html(), unsafe_allow_html=True)

# ─── Sidebar ─────────────────────────────────────────────
with st.sidebar:
    st.markdown("### 🎮 Simulation Controls")
    st.caption("Ini adalah mockup visual — kontrol tidak berfungsi.")
    st.markdown("---")
    st.markdown("### 📋 UX Improvements (vs Current)")
    for title, desc in [
        ("Zero-click overview", "Semua leads terlihat sekilas tanpa klik apapun"),
        ("One-click chat", "Klik 1x conversation → langsung lihat full chat"),
        ("Unread badges", "Langsung tahu siapa yang baru reply (🔵 biru = 1 pesan, 🔴 = 2+)"),
        ("Persistent selection", "Lead terpilih tetap saat refresh via query param ?lead=123"),
        ("Fixed-height chat", "Chat terbaru selalu visible di bottom — tidak perlu scroll"),
        ("Always-visible composer", "Tidak perlu scroll untuk mengetik balasan"),
        ("Filter tabs", "Filter All / Unread / Needs Reply / Active per stage"),
        ("Date grouping", "Chat dikelompokkan per hari (Today / Yesterday / date)"),
        ("Compact lead info", "Konteks lead di bottom bar — tidak menghalangi chat"),
    ]:
        st.markdown(f"**✅ {title}**  \n↳ _{desc}_")
    st.markdown("---")
    st.caption("Lihat detail di `Context/1.UXRedesign.md`")
