"""WebSocket für Echtzeitfunktionen.

Ablauf (Protokoll 2, ab Phase 2):
1. Client verbindet sich mit /api/v1/ws
2. Erste Nachricht innerhalb von 5 Sekunden: {"type": "auth", "token": "<Access-Token>"}
   (Token bewusst nicht in der URL, damit es nicht in Server-Logs landet)
3. Server antwortet {"type": "welcome", "protocol": 2, "user_id": "..."}
4. Danach: "ping" -> {"type": "pong"}

Ab Phase 5/6 laufen hier Einkaufslisten-, Chat- und Standort-Ereignisse.
Ein Client erhält nur Ereignisse, die er auch über die REST-API lesen dürfte.
"""

import asyncio
import json

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.db.session import _session_factory
from app.modules.auth.deps import authenticate_token

router = APIRouter(tags=["realtime"])

PROTOCOL = 2
MAX_MESSAGE_BYTES = 4096
AUTH_TIMEOUT_SECONDS = 5


def _check_token(token: str | None) -> str | None:
    db = _session_factory()()
    try:
        current = authenticate_token(db, token)
        return str(current.id) if current else None
    finally:
        db.close()


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        raw = await asyncio.wait_for(websocket.receive_text(), AUTH_TIMEOUT_SECONDS)
        msg = json.loads(raw) if len(raw) <= MAX_MESSAGE_BYTES else {}
    except (TimeoutError, json.JSONDecodeError, WebSocketDisconnect):
        await _close_unauthorized(websocket)
        return
    token = msg.get("token") if isinstance(msg, dict) and msg.get("type") == "auth" else None
    user_id = await asyncio.to_thread(_check_token, token if isinstance(token, str) else None)
    if user_id is None:
        await _close_unauthorized(websocket)
        return

    await websocket.send_json({"type": "welcome", "protocol": PROTOCOL, "user_id": user_id})
    try:
        while True:
            raw = await websocket.receive_text()
            if len(raw.encode()) > MAX_MESSAGE_BYTES:
                await websocket.close(code=1009, reason="Nachricht zu groß")
                return
            if raw == "ping":
                await websocket.send_json({"type": "pong"})
            else:
                await websocket.send_json({"type": "error", "detail": "Unbekannter Befehl"})
    except WebSocketDisconnect:
        return


async def _close_unauthorized(websocket: WebSocket) -> None:
    try:
        await websocket.close(code=4401, reason="Nicht angemeldet")
    except RuntimeError:
        pass
