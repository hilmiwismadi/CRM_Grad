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
            timeout=20,
        )
        # Parse body whether HTTP 200 or 500 — the WA server returns structured
        # JSON {success, ack, detail} on both success and failure. We want the
        # clean human-readable 'detail' field, not the raw JSON string.
        try:
            body = resp.json()
        except Exception:
            body = None

        if not resp.ok:
            # Try to extract structured fields from the error response body.
            if isinstance(body, dict):
                return {
                    "success": False,
                    "error": body.get("detail") or body.get("error") or f"HTTP {resp.status_code}",
                    "ack": body.get("ack"),
                    "messageId": body.get("messageId"),
                    "lid": body.get("lid"),
                }
            return {"success": False, "error": f"HTTP {resp.status_code}: {resp.text[:200]}"}

        if isinstance(body, dict) and body.get("success") is False:
            # The WA server returns {success:false, ack:-1, detail:...} on delivery
            # failure even though the HTTP status is 200. Surface that as a failure
            # so the caller (server/main.py) raises HTTPException(500) and the
            # frontend shows the error instead of marking the lead as "sent".
            return {
                "success": False,
                "error": body.get("detail") or body.get("error") or "WhatsApp delivery failed",
                "ack": body.get("ack"),
                "messageId": body.get("messageId"),
                "lid": body.get("lid"),
            }
        # Genuine success — also surface ack + lid for logging/tracing if present.
        # lid (Linked Device ID) lets the CRM persist LID<->lead mapping at
        # send-time so incoming replies can be matched deterministically.
        if isinstance(body, dict):
            return {
                "success": True,
                "ack": body.get("ack"),
                "messageId": body.get("messageId"),
                "detail": body.get("detail"),
                "lid": body.get("lid"),
            }
        return body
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


def check_wa_number(phone_number: str) -> dict:
    """Ask the WA server whether a number is registered on WhatsApp.
    Returns {registered: bool, formatted: str, detail?: str}. Does NOT send a message.
    Safe to call before every send to avoid wasting a cold-outreach attempt on an
    invalid number, and to surface 'not on WhatsApp' to the user."""
    try:
        resp = requests.get(
            urljoin(WA_SERVER_URL, "/check"),
            params={"phone": phone_number},
            timeout=8,
        )
        if not resp.ok:
            return {"registered": False, "error": f"HTTP {resp.status_code}: {resp.text}"}
        body = resp.json()
        results = body.get("results") if isinstance(body, dict) else None
        if isinstance(results, list) and results:
            return results[0]
        return {"registered": False, "error": "empty response from WA server"}
    except requests.ConnectionError:
        return {"registered": False, "error": "Cannot connect to WhatsApp server"}
    except Exception as e:
        return {"registered": False, "error": str(e)}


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
