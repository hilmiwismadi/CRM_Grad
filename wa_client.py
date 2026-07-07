import os
import requests
from urllib.parse import urljoin
from dotenv import load_dotenv

load_dotenv()

APP_LAYER_URL = os.getenv("APP_LAYER_URL", "http://localhost:3000")
WA_SERVER_URL = os.getenv("WA_SERVER_URL", "http://localhost:3100")


def get_wa_status() -> dict:
    try:
        resp = requests.get(urljoin(WA_SERVER_URL, "/status"), timeout=5)
        return resp.json() if resp.ok else {"state": "error", "message": f"HTTP {resp.status_code}"}
    except requests.ConnectionError:
        return {"state": "disconnected", "message": "Cannot connect to WhatsApp server"}
    except Exception as e:
        return {"state": "error", "message": str(e)}


def send_wa_message(phone_number: str, message: str, file_url: str = "") -> dict:
    try:
        payload = {"phoneNumber": phone_number, "message": message}
        if file_url:
            payload["file"] = file_url if file_url.startswith("http") else f"http://localhost:5173{file_url}"
        resp = requests.post(
            urljoin(WA_SERVER_URL, "/send"),
            json=payload,
            timeout=15,
        )
        return resp.json() if resp.ok else {"success": False, "error": f"HTTP {resp.status_code}: {resp.text}"}
    except requests.ConnectionError:
        return {"success": False, "error": "Cannot connect to WhatsApp server"}
    except Exception as e:
        return {"success": False, "error": str(e)}


def poll_incoming(since_id: int = 0) -> dict:
    try:
        resp = requests.get(urljoin(WA_SERVER_URL, "/incoming"), params={"since": since_id}, timeout=5)
        return resp.json() if resp.ok else {"messages": [], "lastId": since_id}
    except Exception:
        return {"messages": [], "lastId": since_id}


def normalize_phone(phone: str) -> list[str]:
    digits = "".join(c for c in phone if c.isdigit())
    variants = [digits]
    if digits.startswith("62") and len(digits) >= 10:
        variants.append("0" + digits[2:])
        variants.append(digits[2:])
    if digits.startswith("0") and len(digits) >= 10:
        variants.append(digits[1:])
        variants.append("62" + digits[1:])
    if len(digits) > 10:
        variants.append(digits[-10:])
    if len(digits) > 9:
        variants.append(digits[-9:])
    return variants


def phone_matches(lead_phone: str, wa_phone: str) -> bool:
    if not lead_phone or not wa_phone:
        return False
    lead_variants = set(normalize_phone(lead_phone))
    wa_variants = set(normalize_phone(wa_phone))
    return bool(lead_variants & wa_variants)
