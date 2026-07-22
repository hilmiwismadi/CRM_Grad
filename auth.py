"""
Lightweight auth for the CRM — stdlib only (no passlib/jose needed).
- Passwords: PBKDF2-HMAC-SHA256 with per-password salt.
- Tokens: HMAC-SHA256 signed, base64url payload with expiry (stateless).

Secret resolution order: env AUTH_SECRET -> persisted .auth_secret file (auto-created).
Keeping the secret stable across restarts keeps issued tokens valid.
"""
import hashlib
import hmac
import os
import base64
import json
import secrets
import time
from typing import Optional

_SECRET_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".auth_secret")
_PBKDF2_ITER = 200_000


def _get_secret() -> bytes:
    env = os.getenv("AUTH_SECRET")
    if env:
        return env.encode()
    if os.path.exists(_SECRET_FILE):
        with open(_SECRET_FILE, "rb") as f:
            data = f.read().strip()
            if data:
                return data
    sec = secrets.token_hex(32).encode()
    with open(_SECRET_FILE, "wb") as f:
        f.write(sec)
    return sec


_SECRET = _get_secret()


# ── Password hashing ─────────────────────────────────────────

def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, _PBKDF2_ITER)
    return f"pbkdf2_sha256${_PBKDF2_ITER}${salt.hex()}${dk.hex()}"


def verify_password(pw: str, stored: str) -> bool:
    try:
        algo, iters, salt_hex, hash_hex = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt_hex), int(iters))
        return hmac.compare_digest(dk.hex(), hash_hex)
    except Exception:
        return False


# ── Tokens ───────────────────────────────────────────────────

def _b64e(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _b64d(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def create_token(user_id: int, role: str, ttl_hours: int = 12) -> str:
    payload = {"uid": user_id, "role": role, "exp": int(time.time()) + ttl_hours * 3600}
    body = _b64e(json.dumps(payload, separators=(",", ":")).encode())
    sig = _b64e(hmac.new(_SECRET, body.encode(), hashlib.sha256).digest())
    return f"{body}.{sig}"


def verify_token(token: str) -> Optional[dict]:
    try:
        body, sig = token.split(".")
        expected = _b64e(hmac.new(_SECRET, body.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expected):
            return None
        payload = json.loads(_b64d(body))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None
