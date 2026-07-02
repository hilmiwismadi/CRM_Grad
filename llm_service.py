import os
import re
from openai import OpenAI
from dotenv import load_dotenv

load_dotenv()

API_KEY = os.getenv("LLM_API_KEY", "")
BASE_URL = os.getenv("LLM_BASE_URL", "https://a.izcy.tech/v1")
MODEL = os.getenv("LLM_MODEL", "DeepSeek V4 Flash")

_client = None


def get_client() -> OpenAI:
    global _client
    if _client is None:
        _client = OpenAI(api_key=API_KEY, base_url=BASE_URL)
    return _client


SYSTEM_PROMPT = """Anda adalah asisten kirim pesan WhatsApp cold-chat Roetix.
Roetix = platform registrasi tiket & pendaftaran lomba di Indonesia.

ATURAN PESAN WA:
- Bahasa Indonesia santai, tidak kaku
- Maks 3 kalimat pendek
- Sesuaikan tone dengan respon lawan bicara
- First contact: perkenalan ringan, jangan langsung jualan
- Jika ditanya tentang Roetix: jelaskan platform registrasi event, tawarkan kerjasama fresh-money 500k-3juta
- Jika minta kontak: sopan, sampaikan tujuan
- Personalisasi dengan nama event & kontak

FORMAT OUTPUT: HANYA teks pesan WA. Tidak ada penjelasan."""


def _extract_wa_message(raw: str) -> str:
    """Extract the actual WhatsApp message from LLM output that contains reasoning."""
    raw = raw.strip()
    raw = raw.replace("```", "").replace("```", "")

    # Find the last paragraph that looks like an actual WhatsApp message
    # (starts with common Indonesian WA message openers)
    wa_openers = [
        "Permisi", "Halo", "Hai", "Selamat", "Terima", "Kami", "Mohon",
        "Apakah", "Boleh", "Maaf", "Izin", "Salam", "Assalam", "Hi",
    ]
    lines = raw.split("\n")
    # Walk backwards to find first line that looks like a WA message
    for i in range(len(lines) - 1, -1, -1):
        line = lines[i].strip()
        if not line:
            continue
        # Find the LAST WA opener occurrence (model may quote template earlier)
        best_idx = -1
        for opener in wa_openers:
            idx = line.rfind(opener)  # rfind = last occurrence
            if idx > best_idx:
                best_idx = idx
        if best_idx >= 0:
            result = line[best_idx:]
            if i + 1 < len(lines):
                result += "\n" + "\n".join(lines[i + 1:])
            return result.strip()

    # Fallback: take the last non-empty line(s) after last period
    sentences = re.split(r"(?<=[.!?])\s+", raw)
    if len(sentences) > 3:
        # Last 1-3 sentences are likely the message
        return " ".join(sentences[-2:]).strip()

    # Strip markdown quotes
    if raw.startswith('"') and raw.endswith('"'):
        raw = raw[1:-1]

    return raw


def generate_reply(
    template_message: str,
    llm_context: str,
    lead_context: dict,
    chat_history: list[dict],
    incoming_message: str | None = None,
) -> str:
    if not API_KEY:
        return template_message

    lead_info = f"""LEAD INFO:
- Event: {lead_context.get('event_title', 'Unknown')}
- Organizer: {lead_context.get('event_organizer', 'Unknown')}
- Pipeline Stage: {lead_context.get('pipeline_stage', 'LEAD')}
- Contact Name: {lead_context.get('current_name', 'Belum diketahui')}
- Location: {lead_context.get('location', 'Tidak diketahui')}
- Timeline: {lead_context.get('timeline_str', 'Tidak diketahui')}"""

    history_str = "TEMPLATE INTENT:\n" + llm_context + "\n\nFIXED TEMPLATE (base):\n" + template_message + "\n\n"
    if lead_context.get("emails"):
        history_str += f"Emails: {lead_context['emails']}\n"
    if lead_context.get("contact_persons"):
        history_str += f"Contact Persons: {lead_context['contact_persons']}\n"

    history_str += "\nCHAT HISTORY:\n"
    if chat_history:
        for chat in chat_history[-10:]:
            direction = "KITA" if chat["is_outgoing"] else "MEREKA"
            history_str += f"[{direction}] {chat['message']}\n"
    else:
        history_str += "(Belum ada chat — ini first contact)\n"

    user_prompt = lead_info + "\n\n" + history_str
    if incoming_message:
        user_prompt += f"\nPESAN MASUK DARI MEREKA:\n{incoming_message}\n"

    user_prompt += "\nTulis pesan WA yang akan dikirim (HANYA teks pesannya saja):\n\nPesan:"

    try:
        client = get_client()
        response = client.chat.completions.create(
            model=MODEL,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.8,
            max_tokens=300,
        )
        raw = ("Pesan:" + response.choices[0].message.content) if response.choices[0].message.content else ""
        return _extract_wa_message(raw)
    except Exception as e:
        return f"[LLM Error: {e}]\n\n{template_message}"
