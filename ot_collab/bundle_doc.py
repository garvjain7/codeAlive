"""
Live state of bundle text files: the only write path for their content.

The server never transforms operations. It accepts a push only when the client is
on the current version, otherwise it sends the missing updates and the client
rebases them (@codemirror/collab protocol).

Redis hash bundle_doc:{file_id} holds doc, version, base, epoch and editor;
bundle_doc:{file_id}:log holds the updates from version `base` onwards.
Locks and sockets are process-local, like ConnectionManager (single instance).
"""

import asyncio
import json
import logging
import uuid
from collections import defaultdict

import db.connection as db_conn
import db.bundles as db_bundles
from core.redis_client import async_redis
from core.utils import compress_code, decompress_code, validate_code
from .models import ROOM_TTL_SECONDS

logger = logging.getLogger(__name__)

MAX_LOG = 1000

_locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
sockets: dict[str, set] = defaultdict(set)


def _key(file_id: str) -> str:
    return f"bundle_doc:{file_id}"


def _log_key(file_id: str) -> str:
    return f"bundle_doc:{file_id}:log"


def normalize(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n")


def apply_changes(doc: str, changes: list) -> str:
    """Apply a CodeMirror ChangeSet.toJSON() value. Its offsets are UTF-16 code units."""
    source = doc.encode("utf-16-le")
    out, pos = [], 0
    for part in changes:
        if isinstance(part, int):
            length, inserted, keep = part, None, True
        else:
            length, inserted, keep = part[0], "\n".join(part[1:]), False
        end = pos + length * 2
        if length < 0 or end > len(source):
            raise ValueError("Change is out of range")
        if keep:
            out.append(source[pos:end])
        else:
            out.append(inserted.encode("utf-16-le"))
        pos = end
    if pos != len(source):
        raise ValueError("Change does not cover the document")
    return b"".join(out).decode("utf-16-le")


async def _load(file_id: str) -> dict:
    """Return the live state, seeding it from Postgres when cold. Caller holds the lock."""
    state = await async_redis.hgetall(_key(file_id))
    if not state:
        async with db_conn.pool.acquire() as conn:
            row = await db_bundles.get_bundle_text_file(conn, file_id)
        if not row:
            raise KeyError(file_id)
        stored = row["encoded_content"]
        state = {
            "doc": normalize(decompress_code(stored)) if stored else "",
            "version": "0",
            "base": "0",
            "epoch": uuid.uuid4().hex,
            "editor": "",
        }
        await async_redis.delete(_log_key(file_id))
        await async_redis.hset(_key(file_id), mapping=state)
    await _touch(file_id)
    return state


async def _touch(file_id: str) -> None:
    await async_redis.expire(_key(file_id), ROOM_TTL_SECONDS)
    await async_redis.expire(_log_key(file_id), ROOM_TTL_SECONDS)


async def snapshot(file_id: str) -> dict:
    async with _locks[file_id]:
        return await _load(file_id)


async def updates_since(file_id: str, version: int) -> list | None:
    """Updates after `version`, or None when the log no longer reaches back that far."""
    state = await async_redis.hgetall(_key(file_id))
    if not state or not int(state["base"]) <= version <= int(state["version"]):
        return None
    raw = await async_redis.lrange(_log_key(file_id), version - int(state["base"]), -1)
    return [json.loads(item) for item in raw]


async def broadcast(file_id: str, message: dict) -> None:
    payload = json.dumps(message)
    for ws in list(sockets.get(file_id, ())):
        try:
            await ws.send_text(payload)
        except Exception:
            sockets[file_id].discard(ws)


async def _commit(file_id: str, state: dict, doc: str, updates: list, editor: str) -> None:
    start = int(state["version"])
    version = start + len(updates)
    log_length = await async_redis.rpush(_log_key(file_id), *[json.dumps(u) for u in updates])
    base = int(state["base"])
    if log_length > MAX_LOG:
        await async_redis.ltrim(_log_key(file_id), -MAX_LOG, -1)
        base = version - MAX_LOG
    await async_redis.hset(_key(file_id), mapping={"doc": doc, "version": version, "base": base, "editor": editor})
    await _touch(file_id)
    await broadcast(file_id, {"type": "updates", "version": start, "updates": updates})


async def push(file_id: str, epoch: str, version: int, updates: list, editor: str) -> bool:
    """Apply client updates. False means the client is behind and must rebase first."""
    async with _locks[file_id]:
        state = await _load(file_id)
        if epoch != state["epoch"] or version != int(state["version"]):
            return False
        doc = state["doc"]
        for update in updates:
            doc = apply_changes(doc, update["changes"])
        validate_code(doc)
        if updates:
            await _commit(file_id, state, doc, updates, editor)
        return True


async def replace(file_id: str, content: str, editor: str) -> None:
    """Whole-document write (HTTP PUT), delivered to live editors as a normal update."""
    content = normalize(content)
    async with _locks[file_id]:
        state = await _load(file_id)
        old_length = len(state["doc"].encode("utf-16-le")) // 2
        inserted = content.split("\n")
        if old_length or content:
            change = [[old_length, *inserted]] if content else [[old_length]]
            await _commit(file_id, state, content, [{"changes": change, "clientID": "http"}], editor)
        await _flush_locked(file_id)


async def _flush_locked(file_id: str) -> bool:
    doc, editor = await async_redis.hmget(_key(file_id), "doc", "editor")
    if doc is None or not editor:
        return True
    try:
        async with db_conn.pool.acquire() as conn:
            return await db_bundles.flush_bundle_text_file(conn, file_id, compress_code(doc), editor)
    except Exception as e:
        logger.warning(f"[Bundle] flush failed file={file_id}: {e}")
        return False


async def flush(file_id: str) -> bool:
    """Persist live content. The Redis state is kept (TTL), so a failed flush loses nothing."""
    async with _locks[file_id]:
        return await _flush_locked(file_id)


async def disconnect_all(file_id: str, code: int) -> None:
    for ws in list(sockets.pop(file_id, ())):
        try:
            await ws.close(code=code)
        except Exception:
            pass


async def drop(file_id: str) -> None:
    async with _locks[file_id]:
        await async_redis.delete(_key(file_id), _log_key(file_id))
    await disconnect_all(file_id, 4404)
