import asyncio
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from api import bundle_router
from db import bundles


def test_text_file_insert_enforces_limit():
    connection = MagicMock()
    connection.transaction.return_value.__aenter__ = AsyncMock()
    connection.transaction.return_value.__aexit__ = AsyncMock(return_value=False)
    connection.fetchrow = AsyncMock()
    connection.fetchval = AsyncMock(return_value=5)

    with pytest.raises(ValueError, match="5 files"):
        asyncio.run(bundles.add_bundle_text_file(connection, uuid4(), "main.py"))


def test_text_save_rejects_file_from_another_bundle(monkeypatch):
    user_id = str(uuid4())
    request = MagicMock()
    request.state.user_id = user_id
    connection = object()

    @asynccontextmanager
    async def get_connection():
        yield connection

    monkeypatch.setattr(bundle_router, "get_conn", get_connection)
    monkeypatch.setattr(bundles, "get_bundle_by_code", AsyncMock(return_value={
        "bundle_type": "text", "can_edit": True, "files": [{"id": uuid4()}],
    }))
    save = AsyncMock()
    monkeypatch.setattr(bundles, "flush_bundle_text_file", save)
    with pytest.raises(HTTPException) as error:
        asyncio.run(bundle_router.save_bundle_text_content(
            request, "example", str(uuid4()), bundle_router.AddTextFileRequest(content="hello"),
        ))
    assert error.value.status_code == 404
    save.assert_not_awaited()
