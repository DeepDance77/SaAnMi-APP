"""Familiennachrichten /api/v1/conversations.

Datenschutz: Nachrichten sehen ausschließlich die Mitglieder einer Unterhaltung –
auch Administratoren können fremde Unterhaltungen nicht lesen.

Seit 0.13.0 (Live-Chat):
- nur Text (Emojis sind Text) – keine Bilder oder Dateien mehr, damit der Server wenig Daten hält
- Nachrichten verschwinden nach MESSAGE_RETENTION_HOURS (Standard 72 h): Sie werden ab dann
  nicht mehr ausgeliefert und vom Worker endgültig gelöscht (inkl. alter Anhänge und
  Nachrichten-Benachrichtigungen); Backups enthalten keine Nachrichten.
"""

import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.realtime import hub
from app.core import files
from app.core.config import get_settings
from app.db.session import get_db
from app.modules.auth.deps import CurrentUser, require
from app.modules.messages.models import (
    Conversation,
    ConversationMember,
    Message,
    MessageAttachment,
)
from app.modules.notifications.service import notify
from app.modules.users.models import User

router = APIRouter(tags=["messages"])
Db = Depends(get_db)
Read = Depends(require("messages", "read"))
Create = Depends(require("messages", "create"))

MAX_BODY = 4000


def message_cutoff(now: datetime | None = None) -> datetime:
    """Ältere Nachrichten gelten als gelöscht (auch bevor der Worker sie entfernt hat)."""
    hours = get_settings().message_retention_hours
    return (now or datetime.now(UTC)) - timedelta(hours=hours)


class ConversationIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    member_ids: list[uuid.UUID] = Field(
        min_length=1, max_length=50, description="Weitere Teilnehmer (ohne mich)"
    )
    title: str | None = Field(default=None, max_length=100)


class MemberOut(BaseModel):
    user_id: uuid.UUID
    last_read_at: datetime | None


class ConversationOut(BaseModel):
    id: uuid.UUID
    title: str | None
    is_group: bool
    members: list[MemberOut]
    last_message_at: datetime | None
    last_message_preview: str | None
    unread: int


class AttachmentOut(BaseModel):
    id: uuid.UUID
    kind: str
    original_name: str
    mime_type: str
    size_bytes: int
    width: int | None
    height: int | None


class MessageOut(BaseModel):
    id: uuid.UUID
    conversation_id: uuid.UUID
    sender_id: uuid.UUID | None
    body: str | None
    created_at: datetime
    # Ab diesem Zeitpunkt verschwindet die Nachricht (created_at + Aufbewahrungsfrist)
    expires_at: datetime
    attachments: list[AttachmentOut]
    # Lesebestätigung: Mitglieder (außer Absender), die diese Nachricht gelesen haben
    read_by: list[uuid.UUID]


class UnreadOut(BaseModel):
    unread: int


def _membership(
    db: Session, current: CurrentUser, conv_id: uuid.UUID
) -> tuple[Conversation, ConversationMember]:
    conv = db.get(Conversation, conv_id)
    if conv is None or conv.family_id != current.user.family_id:
        raise HTTPException(404, detail="Unterhaltung nicht gefunden.")
    me = next((m for m in conv.members if m.user_id == current.id), None)
    if me is None:
        raise HTTPException(404, detail="Unterhaltung nicht gefunden.")
    return conv, me


def _unread(db: Session, conv_id: uuid.UUID, me: ConversationMember) -> int:
    stmt = (
        select(func.count())
        .select_from(Message)
        .where(
            Message.conversation_id == conv_id,
            Message.sender_id != me.user_id,
            Message.created_at >= message_cutoff(),
        )
    )
    if me.last_read_at is not None:
        stmt = stmt.where(Message.created_at > me.last_read_at)
    return db.scalar(stmt) or 0


def _conv_out(db: Session, conv: Conversation, me: ConversationMember) -> ConversationOut:
    last = db.scalar(
        select(Message)
        .where(Message.conversation_id == conv.id, Message.created_at >= message_cutoff())
        .order_by(Message.created_at.desc())
        .limit(1)
    )
    preview = None
    if last is not None:
        preview = (last.body or "")[:80] or (
            "📷 Bild" if any(a.kind == "image" for a in last.attachments) else "📎 Datei"
        )
    return ConversationOut(
        id=conv.id,
        title=conv.title,
        is_group=conv.is_group,
        members=[MemberOut(user_id=m.user_id, last_read_at=m.last_read_at) for m in conv.members],
        last_message_at=last.created_at if last is not None else None,
        last_message_preview=preview,
        unread=_unread(db, conv.id, me),
    )


def _msg_out(m: Message, conv: Conversation) -> MessageOut:
    readers = [
        mem.user_id
        for mem in conv.members
        if mem.user_id != m.sender_id
        and mem.last_read_at is not None
        and mem.last_read_at >= m.created_at
    ]
    return MessageOut(
        id=m.id,
        conversation_id=m.conversation_id,
        sender_id=m.sender_id,
        body=m.body,
        created_at=m.created_at,
        expires_at=m.created_at + timedelta(hours=get_settings().message_retention_hours),
        attachments=[
            AttachmentOut(
                id=a.id,
                kind=a.kind,
                original_name=a.original_name,
                mime_type=a.mime_type,
                size_bytes=a.size_bytes,
                width=a.width,
                height=a.height,
            )
            for a in m.attachments
        ],
        read_by=readers,
    )


@router.get("/conversations", response_model=list[ConversationOut])
def list_conversations(current: CurrentUser = Read, db: Session = Db) -> list[ConversationOut]:
    rows = db.execute(
        select(Conversation, ConversationMember)
        .join(ConversationMember, ConversationMember.conversation_id == Conversation.id)
        .where(
            ConversationMember.user_id == current.id,
            Conversation.family_id == current.user.family_id,
        )
        .order_by(func.coalesce(Conversation.last_message_at, Conversation.created_at).desc())
    ).all()
    return [_conv_out(db, c, m) for c, m in rows]


@router.get("/conversations/unread-count", response_model=UnreadOut)
def unread_total(current: CurrentUser = Read, db: Session = Db) -> UnreadOut:
    mems = db.scalars(select(ConversationMember).where(ConversationMember.user_id == current.id))
    return UnreadOut(unread=sum(_unread(db, m.conversation_id, m) for m in mems))


@router.post("/conversations", response_model=ConversationOut, status_code=201)
def create_conversation(
    payload: ConversationIn, current: CurrentUser = Create, db: Session = Db
) -> ConversationOut:
    others = [u for u in dict.fromkeys(payload.member_ids) if u != current.id]
    if not others:
        raise HTTPException(422, detail="Bitte mindestens ein weiteres Familienmitglied auswählen.")
    found = set(
        db.scalars(
            select(User.id).where(
                User.id.in_(others),
                User.family_id == current.user.family_id,
                User.is_active.is_(True),
            )
        )
    )
    if len(found) != len(others):
        raise HTTPException(422, detail="Unbekanntes Familienmitglied.")
    title = (payload.title or "").strip() or None
    is_group = len(others) > 1 or title is not None
    if not is_group:
        # Einzelchat: bestehende Unterhaltung der beiden wiederverwenden
        mine = select(ConversationMember.conversation_id).where(
            ConversationMember.user_id == current.id
        )
        theirs = select(ConversationMember.conversation_id).where(
            ConversationMember.user_id == others[0]
        )
        for conv in db.scalars(
            select(Conversation).where(
                Conversation.is_group.is_(False),
                Conversation.id.in_(mine),
                Conversation.id.in_(theirs),
            )
        ):
            if set(conv.member_ids) == {current.id, others[0]}:
                me = next(m for m in conv.members if m.user_id == current.id)
                return _conv_out(db, conv, me)
    conv = Conversation(
        family_id=current.user.family_id, title=title, is_group=is_group, created_by=current.id
    )
    conv.members = [ConversationMember(user_id=u) for u in [current.id, *others]]
    db.add(conv)
    db.commit()
    db.refresh(conv)
    me = next(m for m in conv.members if m.user_id == current.id)
    return _conv_out(db, conv, me)


@router.get("/conversations/{conv_id}", response_model=ConversationOut)
def get_conversation(
    conv_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> ConversationOut:
    conv, me = _membership(db, current, conv_id)
    return _conv_out(db, conv, me)


@router.get("/conversations/{conv_id}/messages", response_model=list[MessageOut])
def list_messages(
    conv_id: uuid.UUID,
    before: datetime | None = Query(None, description="Ältere Nachrichten nachladen"),
    limit: int = Query(50, ge=1, le=200),
    current: CurrentUser = Read,
    db: Session = Db,
) -> list[MessageOut]:
    conv, _ = _membership(db, current, conv_id)
    stmt = select(Message).where(
        Message.conversation_id == conv.id, Message.created_at >= message_cutoff()
    )
    if before is not None:
        stmt = stmt.where(Message.created_at < before)
    rows = list(db.scalars(stmt.order_by(Message.created_at.desc()).limit(limit)))
    rows.reverse()  # chronologisch
    return [_msg_out(m, conv) for m in rows]


@router.post("/conversations/{conv_id}/messages", response_model=MessageOut, status_code=201)
async def send_message(
    conv_id: uuid.UUID,
    body: str | None = Form(None, max_length=MAX_BODY),
    attachments: list[UploadFile] | None = File(None),
    current: CurrentUser = Create,
    db: Session = Db,
) -> MessageOut:
    """Textnachricht senden (multipart/form-data `body`; Emojis erlaubt).

    Anhänge werden seit 0.13.0 abgelehnt (nur Text, damit der Server wenig Daten hält).
    """
    conv, me = _membership(db, current, conv_id)
    if attachments:
        raise HTTPException(
            422, detail="Im Chat können nur Textnachrichten (mit Emojis) gesendet werden."
        )
    text = (body or "").strip() or None
    if text is None:
        raise HTTPException(422, detail="Die Nachricht ist leer.")
    now = datetime.now(UTC)
    msg = Message(conversation_id=conv.id, sender_id=current.id, body=text, created_at=now)
    db.add(msg)
    conv.last_message_at = now
    me.last_read_at = now  # eigene Nachricht gilt als gelesen
    db.flush()
    sender = current.user.first_name
    preview = text[:120]
    notify(
        db,
        family_id=conv.family_id,
        recipients=conv.member_ids,
        type="message",
        title=f"{sender}{' in ' + conv.title if conv.title else ''}",
        body=preview,
        data={"kind": "message", "conversation_id": str(conv.id)},
        dedupe_key=f"message:{msg.id}",
        exclude=current.id,
    )
    db.commit()
    db.refresh(msg)
    hub.publish(
        conv.family_id,
        {"type": "message", "conversation_id": str(conv.id), "message_id": str(msg.id)},
        user_ids=conv.member_ids,
    )
    return _msg_out(msg, conv)


@router.post("/conversations/{conv_id}/read", response_model=ConversationOut)
def mark_read(conv_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db) -> ConversationOut:
    conv, me = _membership(db, current, conv_id)
    me.last_read_at = datetime.now(UTC)
    db.commit()
    hub.publish(
        conv.family_id,
        {"type": "read", "conversation_id": str(conv.id), "user_id": str(current.id)},
        user_ids=conv.member_ids,
    )
    return _conv_out(db, conv, me)


@router.get("/attachments/{attachment_id}")
def get_attachment(
    attachment_id: uuid.UUID, current: CurrentUser = Read, db: Session = Db
) -> FileResponse:
    att = db.get(MessageAttachment, attachment_id)
    if att is None:
        raise HTTPException(404, detail="Anhang nicht gefunden.")
    msg = db.get(Message, att.message_id)
    _membership(db, current, msg.conversation_id)  # nur Mitglieder
    if msg.created_at < message_cutoff():
        raise HTTPException(404, detail="Anhang nicht gefunden.")
    try:
        path = files.resolve(att.file_path)
    except files.FileRejected as e:
        raise HTTPException(e.status_code, detail=e.message) from e
    if not path.is_file():
        raise HTTPException(404, detail="Anhang nicht gefunden.")
    disposition = (
        "inline" if att.kind == "image" or att.mime_type == "application/pdf" else "attachment"
    )
    return FileResponse(
        path,
        media_type=att.mime_type,
        filename=att.original_name,
        content_disposition_type=disposition,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )
