import logging
import re
from datetime import datetime
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel
import bcrypt
from db.connection import get_conn
import uuid
from ot_collab.db import rooms as collab_db
from core.config import ENABLE_ROOMS
from core.utils import decompress_code
from core.redis_client import async_redis
from services.file_service import get_r2_client

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/profile", tags=["profile"])

@router.get("/summary")
async def get_profile_summary(request: Request):
    user_id_raw = getattr(request.state, "user_id", None)
    if not user_id_raw:
        raise HTTPException(401, "Login required")
    
    user_id = uuid.UUID(user_id_raw)
        
    async with get_conn() as conn:
        # 1. User Info
        user = await conn.fetchrow("SELECT username, email, created_at FROM users WHERE user_id = $1", user_id)
        if not user:
            raise HTTPException(404, "User not found")
        
        # 2. Stats
        total = await conn.fetchval("SELECT COUNT(*) FROM user_snippets WHERE owner_id = $1", user_id)
        protected = await conn.fetchval("SELECT COUNT(*) FROM user_snippets WHERE owner_id = $1 AND is_password_protected = TRUE", user_id)
        langs_count = await conn.fetchval("SELECT COUNT(DISTINCT language) FROM user_snippets WHERE owner_id = $1", user_id)
        
        room_count = 0
        if ENABLE_ROOMS:
            try:
                room_count = await conn.fetchval("SELECT COUNT(*) FROM rooms WHERE host_id = $1", user_id)
            except Exception as e:
                logger.warning(f"Rooms query failed (optional module): {e}")
                room_count = 0
        
        # 3. Language Distribution
        lang_rows = await conn.fetch("""
            SELECT language, COUNT(*) as count
            FROM user_snippets
            WHERE owner_id = $1
            GROUP BY language
            ORDER BY count DESC
        """, user_id)
        
        total_count = sum(r["count"] for r in lang_rows) if lang_rows else 0
        lang_dist = []
        for r in lang_rows:
            lang_dist.append({
                "language": r["language"] or "text",
                "count": r["count"],
                "percentage": round((r["count"] / total_count) * 100) if total_count > 0 else 0
            })
            
        # 4. Recent Snippets (Top 5)
        recent_rows = await conn.fetch("""
            SELECT code_id, language, title, is_password_protected, created_at
            FROM user_snippets
            WHERE owner_id = $1
            ORDER BY created_at DESC
            LIMIT 5
        """, user_id)
        
        return {
            "user": {
                "username": user["username"],
                "email": user["email"],
                "joined_at": user["created_at"].isoformat()
            },
            "stats": {
                "total": total,
                "protected": protected,
                "languages": langs_count,
                "rooms": room_count
            },
            "languages": lang_dist,
            "recent": [dict(r) for r in recent_rows]
        }


@router.get("/collab-history")
async def get_collab_history(request: Request):
    """Return history of all workshops created by the user."""
    user_id_raw = getattr(request.state, "user_id", None)
    if not user_id_raw:
        raise HTTPException(401, "Login required")

    if not ENABLE_ROOMS:
        return {"history": []}
        
    async with get_conn() as conn:
        try:
            history = await collab_db.get_user_room_history(conn, user_id_raw)
        except Exception as e:
            logger.warning(f"Collab history query failed (optional module): {e}")
            history = []
        return {"history": history}



# ── Account management ───────────────────────────────────────────────

_USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,30}$")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class AccountUpdate(BaseModel):
    username: str
    email: str


class PasswordChange(BaseModel):
    current_password: str
    new_password: str


class AccountDelete(BaseModel):
    password: str


def _require_user(request: Request) -> uuid.UUID:
    raw = getattr(request.state, "user_id", None)
    if not raw:
        raise HTTPException(401, "Login required")
    return uuid.UUID(raw)


async def _load_user_checked(conn, user_id: uuid.UUID, password: str):
    """Fetch the user and make sure the supplied current password is right."""
    user = await conn.fetchrow("SELECT * FROM users WHERE user_id = $1", user_id)
    if not user:
        raise HTTPException(404, "User not found")
    if not password or not bcrypt.checkpw(password.encode(), user["password_hash"].encode()):
        raise HTTPException(401, "Current password is incorrect")
    return user


@router.patch("/account")
async def update_account(data: AccountUpdate, request: Request):
    """Change username and/or email."""
    user_id = _require_user(request)
    username, email = data.username.strip(), data.email.strip().lower()
    if not _USERNAME_RE.match(username):
        raise HTTPException(400, "Username must be 3-30 characters: letters, numbers, . _ -")
    if not _EMAIL_RE.match(email):
        raise HTTPException(400, "Enter a valid email address")

    async with get_conn() as conn:
        taken = await conn.fetchrow(
            "SELECT 1 FROM users WHERE user_id <> $1 AND (lower(username) = lower($2) OR lower(email) = $3)",
            user_id, username, email,
        )
        if taken:
            raise HTTPException(400, "That username or email is already in use")
        await conn.execute("UPDATE users SET username = $1, email = $2 WHERE user_id = $3", username, email, user_id)
    return {"ok": True, "username": username, "email": email}


@router.post("/password")
async def change_password(data: PasswordChange, request: Request):
    """Change password. Needs the current one."""
    user_id = _require_user(request)
    if len(data.new_password) < 8:
        raise HTTPException(400, "New password must be at least 8 characters")
    if data.new_password == data.current_password:
        raise HTTPException(400, "New password must be different from the current one")

    async with get_conn() as conn:
        await _load_user_checked(conn, user_id, data.current_password)
        new_hash = bcrypt.hashpw(data.new_password.encode(), bcrypt.gensalt()).decode()
        await conn.execute("UPDATE users SET password_hash = $1 WHERE user_id = $2", new_hash, user_id)
    return {"ok": True}


@router.get("/export")
async def export_data(request: Request):
    """Download every snippet you own as a JSON file (content decoded)."""
    user_id = _require_user(request)
    async with get_conn() as conn:
        user = await conn.fetchrow("SELECT username, email, created_at FROM users WHERE user_id = $1", user_id)
        rows = await conn.fetch(
            """SELECT code_id, title, language, encoded_content, highlights,
                      is_password_protected, expires_at, created_at
               FROM user_snippets WHERE owner_id = $1 ORDER BY created_at DESC""",
            user_id,
        )
        files = await conn.fetch(
            "SELECT file_id, title, original_filename, file_type, file_size_bytes, expires_at, created_at "
            "FROM user_file_uploads WHERE owner_id = $1 ORDER BY created_at DESC",
            user_id,
        )
    snippets = []
    for r in rows:
        try:
            code = decompress_code(r["encoded_content"])
        except Exception:
            code = None
        snippets.append({
            "code_id": r["code_id"], "title": r["title"], "language": r["language"], "code": code,
            "highlights": r["highlights"], "password_protected": r["is_password_protected"],
            "expires_at": r["expires_at"].isoformat(), "created_at": r["created_at"].isoformat(),
        })
    payload = {
        "exported_at": datetime.utcnow().isoformat() + "Z",
        "account": {"username": user["username"], "email": user["email"], "joined_at": user["created_at"].isoformat()},
        "snippets": snippets,
        "files": [
            {**{k: v for k, v in dict(f).items() if k not in ("expires_at", "created_at")},
             "expires_at": f["expires_at"].isoformat(), "created_at": f["created_at"].isoformat(),
             "url": f"/f/{f['file_id']}"}
            for f in files
        ],
        "note": "Files are listed with their links; download file contents from each link while it is still active.",
    }
    return JSONResponse(
        payload,
        headers={"Content-Disposition": 'attachment; filename="codealive-export.json"'},
    )


@router.delete("/account")
async def delete_account(data: AccountDelete, request: Request, response: Response):
    """Permanently delete the account and everything it owns. Needs the password."""
    user_id = _require_user(request)
    async with get_conn() as conn:
        await _load_user_checked(conn, user_id, data.password)
        file_ids = [r["file_id"] for r in await conn.fetch(
            "SELECT file_id FROM user_file_uploads WHERE owner_id = $1", user_id)]
        # Snippets, files, bundles, rooms, access rows and reset tokens go with the user (ON DELETE CASCADE).
        await conn.execute("DELETE FROM users WHERE user_id = $1", user_id)

    # Best-effort: remove the stored file bytes
    if file_ids:
        try:
            client, bucket = get_r2_client()
            for fid in file_ids:
                try:
                    client.delete_object(Bucket=bucket, Key=fid)
                except Exception:
                    pass
        except Exception as e:
            logger.warning(f"R2 cleanup skipped: {e}")

    session_id = request.cookies.get("session_id")
    if session_id:
        await async_redis.delete(f"session:{session_id}")
    out = JSONResponse({"ok": True})
    out.delete_cookie("session_id", path="/", httponly=True, samesite="lax")
    return out
