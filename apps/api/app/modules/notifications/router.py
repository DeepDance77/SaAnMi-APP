"""Benachrichtigungsverlauf und Geräte-Registrierung (/api/v1/notifications, /api/v1/devices)."""

import re
import uuid
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import get_db
from app.modules.auth.deps import CurrentUser, get_current_user
from app.modules.notifications.models import Device, Notification

router = APIRouter(tags=["notifications"])
Db = Depends(get_db)
Me = Depends(get_current_user)

DeliveryStatus = Literal["queued", "sent_to_provider", "delivered_to_provider", "failed"]


class DeliverySummary(BaseModel):
    """Ehrlicher Push-Status: 'delivered_to_provider' heißt an Apple/Google übergeben –
    ob die Meldung auf dem Gerät angezeigt wurde, lässt sich technisch nicht feststellen."""

    status: Literal[
        "none", "disabled", "pending", "sent_to_provider", "delivered_to_provider", "failed"
    ]
    devices: int
    counts: dict[str, int]


class NotificationOut(BaseModel):
    id: uuid.UUID
    type: str
    category: str
    title: str
    body: str | None
    data: dict[str, Any]
    created_at: datetime
    read_at: datetime | None
    push: DeliverySummary


class UnreadCount(BaseModel):
    unread: int


def _summary(n: Notification) -> DeliverySummary:
    counts: dict[str, int] = {}
    for d in n.deliveries:
        counts[d.status] = counts.get(d.status, 0) + 1
    if not n.push_requested:
        status = "disabled"
    elif not n.deliveries:
        status = "none"  # kein registriertes Gerät
    elif counts.get("delivered_to_provider"):
        status = "delivered_to_provider"
    elif counts.get("sent_to_provider"):
        status = "sent_to_provider"
    elif counts.get("queued"):
        status = "pending"
    else:
        status = "failed"
    return DeliverySummary(status=status, devices=len(n.deliveries), counts=counts)


def _out(n: Notification) -> NotificationOut:
    return NotificationOut(
        id=n.id,
        type=n.type,
        category=n.category,
        title=n.title,
        body=n.body,
        data=n.data,
        created_at=n.created_at,
        read_at=n.read_at,
        push=_summary(n),
    )


@router.get("/notifications", response_model=list[NotificationOut])
def list_notifications(
    unread_only: bool = Query(False),
    limit: int = Query(50, ge=1, le=200),
    current: CurrentUser = Me,
    db: Session = Db,
) -> list[NotificationOut]:
    stmt = select(Notification).where(Notification.user_id == current.id)
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
    rows = db.scalars(stmt.order_by(Notification.created_at.desc()).limit(limit))
    return [_out(n) for n in rows]


@router.get("/notifications/unread-count", response_model=UnreadCount)
def unread_count(current: CurrentUser = Me, db: Session = Db) -> UnreadCount:
    n = db.scalar(
        select(func.count())
        .select_from(Notification)
        .where(Notification.user_id == current.id, Notification.read_at.is_(None))
    )
    return UnreadCount(unread=n or 0)


@router.post("/notifications/{notification_id}/read", response_model=NotificationOut)
def mark_read(
    notification_id: uuid.UUID, current: CurrentUser = Me, db: Session = Db
) -> NotificationOut:
    n = db.get(Notification, notification_id)
    if n is None or n.user_id != current.id:
        raise HTTPException(404, detail="Benachrichtigung nicht gefunden.")
    if n.read_at is None:
        n.read_at = datetime.now(UTC)
        db.commit()
    return _out(n)


@router.post("/notifications/read-all", response_model=UnreadCount)
def mark_all_read(current: CurrentUser = Me, db: Session = Db) -> UnreadCount:
    db.execute(
        update(Notification)
        .where(Notification.user_id == current.id, Notification.read_at.is_(None))
        .values(read_at=datetime.now(UTC))
    )
    db.commit()
    return UnreadCount(unread=0)


# ------------------------------------------------------------------ Geräte


_B64URL = re.compile(r"^[A-Za-z0-9_-]+={0,2}$")


class WebPushKeys(BaseModel):
    model_config = ConfigDict(extra="forbid")
    p256dh: str = Field(min_length=20, max_length=200)
    auth: str = Field(min_length=8, max_length=100)

    @field_validator("p256dh", "auth")
    @classmethod
    def _b64(cls, v: str) -> str:
        if not _B64URL.match(v):
            raise ValueError("Ungültiger Schlüssel")
        return v


class DeviceIn(BaseModel):
    """iOS/Android: Expo-Push-Token. Web: Endpunkt-URL des Browser-Push-Dienstes + Schlüssel."""

    model_config = ConfigDict(extra="forbid")
    platform: Literal["ios", "android", "web"]
    push_token: str = Field(min_length=10, max_length=1000)
    device_name: str | None = Field(default=None, max_length=100)
    web_push_keys: WebPushKeys | None = None

    @model_validator(mode="after")
    def _token(self) -> "DeviceIn":
        v = self.push_token = self.push_token.strip()
        if self.platform == "web":
            if not v.startswith("https://") or any(c.isspace() for c in v):
                raise ValueError("Ungültiger Web-Push-Endpunkt")
            if self.web_push_keys is None:
                raise ValueError("Web-Push braucht die Schlüssel des Browsers")
        else:
            if not (
                v.startswith("ExponentPushToken[") or v.startswith("ExpoPushToken[")
            ) or not v.endswith("]"):
                raise ValueError("Ungültiges Push-Token")
            if self.web_push_keys is not None:
                raise ValueError("Schlüssel nur für Web-Push")
        return self


class DeviceOut(BaseModel):
    id: uuid.UUID
    platform: str
    device_name: str | None
    created_at: datetime
    last_seen_at: datetime
    active: bool


def _dev_out(d: Device) -> DeviceOut:
    return DeviceOut(
        id=d.id,
        platform=d.platform,
        device_name=d.device_name,
        created_at=d.created_at,
        last_seen_at=d.last_seen_at,
        active=d.disabled_at is None,
    )


@router.post("/devices", response_model=DeviceOut, status_code=201)
def register_device(payload: DeviceIn, current: CurrentUser = Me, db: Session = Db) -> DeviceOut:
    """Registriert (oder übernimmt) ein Push-Token für den angemeldeten Benutzer."""
    now = datetime.now(UTC)
    d = db.scalar(select(Device).where(Device.push_token == payload.push_token))
    if d is None:
        d = Device(
            user_id=current.id,
            platform=payload.platform,
            push_token=payload.push_token,
            device_name=payload.device_name,
            web_push_keys=payload.web_push_keys.model_dump() if payload.web_push_keys else None,
        )
        db.add(d)
    else:
        # Gerät wechselt den Benutzer (z. B. Tablet der Familie) -> neu zuordnen
        d.user_id = current.id
        d.platform = payload.platform
        d.device_name = payload.device_name
        d.web_push_keys = payload.web_push_keys.model_dump() if payload.web_push_keys else None
        d.disabled_at = None
        d.disabled_reason = None
        d.last_seen_at = now
    db.commit()
    db.refresh(d)
    return _dev_out(d)


@router.get("/devices", response_model=list[DeviceOut])
def list_devices(current: CurrentUser = Me, db: Session = Db) -> list[DeviceOut]:
    return [
        _dev_out(d)
        for d in db.scalars(
            select(Device).where(Device.user_id == current.id).order_by(Device.created_at)
        )
    ]


class DeviceRemove(BaseModel):
    model_config = ConfigDict(extra="forbid")
    push_token: str = Field(max_length=1000)


@router.post("/devices/unregister", status_code=204)
def unregister_device(
    payload: DeviceRemove, current: CurrentUser = Me, db: Session = Db
) -> Response:
    """Beim Abmelden: Dieses Gerät erhält keine Push-Nachrichten mehr für diesen Benutzer."""
    d = db.scalar(
        select(Device).where(Device.push_token == payload.push_token, Device.user_id == current.id)
    )
    if d is not None and d.disabled_at is None:
        d.disabled_at = datetime.now(UTC)
        d.disabled_reason = "logout"
        db.commit()
    return Response(status_code=204)


class WebPushKeyOut(BaseModel):
    public_key: str | None  # None = Web-Push auf diesem Server nicht eingerichtet


@router.get("/devices/web-push-key", response_model=WebPushKeyOut)
def web_push_key(current: CurrentUser = Me) -> WebPushKeyOut:
    """Öffentlicher VAPID-Schlüssel für die Anmeldung des Browsers beim Push-Dienst."""
    s = get_settings()
    return WebPushKeyOut(public_key=s.vapid_public_key if s.web_push_enabled else None)
