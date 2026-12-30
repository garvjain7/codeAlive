"""
WebSocket endpoint for live editing of one bundle text file.

Client → {"type": "push", "epoch", "version", "updates": [{"changes", "clientID"}]}
         {"type": "pull", "epoch", "version"}
Server → {"type": "init", "epoch", "version", "doc", "can_edit"}
         {"type": "updates", "version", "updates"}
         {"type": "error", "code", "message"}
"""

from __future__ import annotations
import json
import logging
import time
import uuid
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

import db.connection as db_conn
from core.redis_client import async_redis
from services.bundle_access import authorize
from . import bundle_doc

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/collab", tags=["bundle_collaboration"])

# Close codes the client treats as final (no reconnect): 4001, 4403, 4404


@router.websocket("/ws/bundle-file/{code}/{file_id}")
async def bundle_file_websocket_endpoint(websocket: WebSocket, code: str, file_id: str):
    await websocket.accept()

    origin = websocket.headers.get("origin")
    if origin and urlsplit(origin).netloc != websocket.headers.get("host"):
        await websocket.close(code=4403)
        return

    session_id = websocket.cookies.get("session_id")
    user_id = await async_redis.get(f"session:{session_id}") if session_id else None
    if not user_id:
        await websocket.close(code=4001)
        return

    try:
        async with db_conn.pool.acquire() as conn:
            bundle, file = await authorize(conn, code, user_id, file_id)
        if bundle["bundle_type"] != "text":
            raise HTTPException(404, "Not a text bundle")
    except HTTPException as e:
        await websocket.close(code=4404 if e.status_code == 404 else 4403)
        return

    file_id = str(uuid.UUID(str(file["id"])))
    can_edit = bundle["can_edit"]
    expires_at = bundle.get("expires_at")

    async def send(message: dict):
        await websocket.send_text(json.dumps(message))

    try:
        bundle_doc.sockets[file_id].add(websocket)
        state = await bundle_doc.snapshot(file_id)
        await send({"type": "init", "epoch": state["epoch"], "version": int(state["version"]),
                    "doc": state["doc"], "can_edit": can_edit})

        while True:
            try:
                msg = json.loads(await websocket.receive_text())
                kind, epoch, version = msg["type"], msg["epoch"], int(msg["version"])
                if expires_at and expires_at.timestamp() <= time.time():
                    await websocket.close(code=4404)
                    break

                if kind == "push":
                    if not can_edit:
                        await send({"type": "error", "code": "permission_denied", "message": "Read-only bundle."})
                        continue
                    if await bundle_doc.push(file_id, epoch, version, msg["updates"], user_id):
                        continue
                elif kind != "pull":
                    continue

                updates = await bundle_doc.updates_since(file_id, version)
                current = await bundle_doc.snapshot(file_id)
                if updates is None or epoch != current["epoch"]:
                    await send({"type": "init", "epoch": current["epoch"], "version": int(current["version"]),
                                "doc": current["doc"], "can_edit": can_edit})
                else:
                    await send({"type": "updates", "version": version, "updates": updates})
            except HTTPException as e:
                await send({"type": "error", "code": "rejected", "message": e.detail})
            except (KeyError, ValueError, TypeError) as e:
                logger.warning(f"[BundleWS] bad message file={file_id}: {e}")
                await send({"type": "error", "code": "rejected", "message": "Invalid change"})
    except WebSocketDisconnect:
        pass
    finally:
        bundle_doc.sockets[file_id].discard(websocket)
        if not bundle_doc.sockets[file_id]:
            await bundle_doc.flush(file_id)
