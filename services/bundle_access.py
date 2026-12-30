"""One authorization check for every HTTP and WebSocket path that touches a bundle."""

import uuid
from datetime import datetime, timezone

from fastapi import HTTPException

import db.bundles as db_bundles


def _require_unlocked(access: dict, what: str) -> None:
    locked_until = access.get("locked_until")
    if locked_until and locked_until > datetime.now(timezone.utc):
        raise HTTPException(403, "Too many failed password attempts")
    if not access.get("first_success_at"):
        raise HTTPException(403, f"{what} password required")


async def authorize(conn, code: str, user_id: str, file_identifier: str | None = None, write: bool = False):
    """Returns (bundle, file). file is None when no file_identifier is given."""
    bundle = await db_bundles.get_bundle_by_code(conn, code, uuid.UUID(user_id))
    if not bundle:
        raise HTTPException(404, "Bundle not found")
    if bundle.get("expires_at") and bundle["expires_at"] <= datetime.now(timezone.utc):
        raise HTTPException(404, "Bundle has expired")

    is_owner = str(bundle["owner_id"]) == user_id
    if bundle["is_password_protected"] and not is_owner:
        _require_unlocked(await db_bundles.get_or_create_bundle_access(conn, bundle["id"], user_id), "Bundle")

    file = None
    if file_identifier is not None:
        file = next((f for f in bundle["files"] if str(f["id"]) == file_identifier), None)
        if not file:
            raise HTTPException(404, "File not found")
        if file["is_password_protected"] and not is_owner:
            get_access = (db_bundles.get_or_create_text_file_access if bundle["bundle_type"] == "text"
                          else db_bundles.get_or_create_binary_file_access)
            _require_unlocked(await get_access(conn, file["id"], user_id), "File")

    if write and not bundle["can_edit"]:
        raise HTTPException(403, "Permission denied")
    return bundle, file
