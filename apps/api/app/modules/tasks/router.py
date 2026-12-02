"""Aufgaben /api/v1/tasks.

Wiederkehrende Aufgaben: Beim Erledigen wird der Verlauf gespeichert und die
Fälligkeit rückt auf das nächste Vorkommen; die Aufgabe bleibt offen.
"""

import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy import case, select
from sqlalchemy.orm import Session

from app.core.timeutil import RecurrenceError, berlin_label, next_occurrence_after, validate_rrule
from app.db.session import get_db
from app.modules.auth.deps import CurrentUser, require
from app.modules.notifications.service import notify
from app.modules.tasks.models import Task, TaskAssignee, TaskCompletion
from app.modules.users.models import User

router = APIRouter(prefix="/tasks", tags=["tasks"])
Db = Depends(get_db)
Priority = Literal["low", "normal", "high"]


class TaskIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    due_at: AwareDatetime | None = None
    priority: Priority = "normal"
    recurrence: str | None = None
    assignee_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    reminder_minutes: list[int] = Field(default_factory=list, max_length=5)

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Bitte einen Titel eingeben")
        return v

    @field_validator("recurrence")
    @classmethod
    def _rrule(cls, v: str | None) -> str | None:
        try:
            return validate_rrule(v)
        except RecurrenceError as e:
            raise ValueError(str(e)) from e

    @field_validator("reminder_minutes")
    @classmethod
    def _rem(cls, v: list[int]) -> list[int]:
        if any(m < 0 or m > 60 * 24 * 28 for m in v):
            raise ValueError("Erinnerungen: 0 bis 4 Wochen vorher")
        return sorted(set(v))


class TaskPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    due_at: AwareDatetime | None = None
    priority: Priority | None = None
    recurrence: str | None = None
    assignee_ids: list[uuid.UUID] | None = Field(default=None, max_length=50)
    reminder_minutes: list[int] | None = Field(default=None, max_length=5)


class TaskOut(BaseModel):
    id: uuid.UUID
    title: str
    description: str | None
    due_at: datetime | None
    priority: Priority
    status: Literal["open", "done"]
    recurrence: str | None
    assignee_ids: list[uuid.UUID]
    reminder_minutes: list[int]
    created_by: uuid.UUID | None
    completed_at: datetime | None
    completed_by: uuid.UUID | None
    overdue: bool


def _out(t: Task) -> TaskOut:
    now = datetime.now(UTC)
    return TaskOut(
        id=t.id,
        title=t.title,
        description=t.description,
        due_at=t.due_at,
        priority=t.priority,
        status=t.status,
        recurrence=t.recurrence,
        assignee_ids=t.assignee_ids,
        reminder_minutes=list(t.reminder_minutes or []),
        created_by=t.created_by,
        completed_at=t.completed_at,
        completed_by=t.completed_by,
        overdue=t.status == "open" and t.due_at is not None and t.due_at < now,
    )


def _get(db: Session, current: CurrentUser, task_id: uuid.UUID) -> Task:
    t = db.get(Task, task_id)
    if t is None or t.family_id != current.user.family_id:
        raise HTTPException(404, detail="Aufgabe nicht gefunden.")
    return t


def _check_assignees(db: Session, current: CurrentUser, ids: list[uuid.UUID]) -> list[uuid.UUID]:
    ids = list(dict.fromkeys(ids))
    if ids:
        found = set(
            db.scalars(
                select(User.id).where(User.id.in_(ids), User.family_id == current.user.family_id)
            )
        )
        if len(found) != len(ids):
            raise HTTPException(422, detail="Unbekanntes Familienmitglied als zuständige Person.")
    return ids


def _notify_assigned(
    db: Session, t: Task, current: CurrentUser, recipients: list[uuid.UUID]
) -> None:
    if not recipients:
        return
    due = f"Fällig: {berlin_label(t.due_at)}" if t.due_at else None
    notify(
        db,
        family_id=t.family_id,
        recipients=recipients,
        type="task_assigned",
        title=f"Neue Aufgabe für dich: {t.title}",
        body=due,
        data={"kind": "task", "task_id": str(t.id)},
        dedupe_key=f"task:assigned:{t.id}:{t.updated_at.isoformat() if t.updated_at else ''}",
        exclude=current.id,
    )


@router.get("", response_model=list[TaskOut])
def list_tasks(
    status: Literal["open", "done", "all"] = Query("open"),
    mine: bool = Query(False, description="Nur mir zugewiesene Aufgaben"),
    limit: int = Query(200, ge=1, le=500),
    current: CurrentUser = Depends(require("tasks", "read")),  # noqa: B008
    db: Session = Db,
) -> list[TaskOut]:
    stmt = select(Task).where(Task.family_id == current.user.family_id)
    if status != "all":
        stmt = stmt.where(Task.status == status)
    if mine:
        stmt = stmt.where(
            Task.id.in_(select(TaskAssignee.task_id).where(TaskAssignee.user_id == current.id))
        )
    prio = case({"high": 0, "normal": 1, "low": 2}, value=Task.priority)
    if status == "done":
        stmt = stmt.order_by(Task.completed_at.desc())
    else:
        stmt = stmt.order_by(Task.due_at.asc().nulls_last(), prio, Task.created_at)
    return [_out(t) for t in db.scalars(stmt.limit(limit))]


@router.post("", response_model=TaskOut, status_code=201)
def create_task(
    payload: TaskIn,
    current: CurrentUser = Depends(require("tasks", "create")),  # noqa: B008
    db: Session = Db,
) -> TaskOut:
    if payload.recurrence and not payload.due_at:
        raise HTTPException(422, detail="Wiederkehrende Aufgaben brauchen eine Fälligkeit.")
    assignees = _check_assignees(db, current, payload.assignee_ids)
    t = Task(
        family_id=current.user.family_id,
        created_by=current.id,
        **payload.model_dump(exclude={"assignee_ids"}),
    )
    t.assignees = [TaskAssignee(user_id=u) for u in assignees]
    db.add(t)
    db.flush()
    db.refresh(t)
    _notify_assigned(db, t, current, assignees)
    db.commit()
    return _out(t)


@router.get("/{task_id}", response_model=TaskOut)
def get_task(
    task_id: uuid.UUID,
    current: CurrentUser = Depends(require("tasks", "read")),  # noqa: B008
    db: Session = Db,
) -> TaskOut:
    return _out(_get(db, current, task_id))


@router.patch("/{task_id}", response_model=TaskOut)
def update_task(
    task_id: uuid.UUID,
    payload: TaskPatch,
    current: CurrentUser = Depends(require("tasks", "update")),  # noqa: B008
    db: Session = Db,
) -> TaskOut:
    t = _get(db, current, task_id)
    changes = payload.model_dump(exclude_unset=True)
    merged = {
        **_out(t).model_dump(
            include={
                "title",
                "description",
                "due_at",
                "priority",
                "recurrence",
                "assignee_ids",
                "reminder_minutes",
            }
        ),
        **changes,
    }
    try:
        checked = TaskIn.model_validate(merged)
    except ValidationError as ex:
        raise HTTPException(422, detail=ex.errors()[0]["msg"].removeprefix("Value error, ")) from ex
    if checked.recurrence and not checked.due_at:
        raise HTTPException(422, detail="Wiederkehrende Aufgaben brauchen eine Fälligkeit.")
    before = set(t.assignee_ids)
    assignees = _check_assignees(db, current, checked.assignee_ids)
    for field in ("title", "description", "due_at", "priority", "recurrence", "reminder_minutes"):
        setattr(t, field, getattr(checked, field))
    if "assignee_ids" in changes:
        t.assignees = [TaskAssignee(user_id=u) for u in assignees]
    t.updated_at = datetime.now(UTC)
    db.flush()
    _notify_assigned(db, t, current, [u for u in assignees if u not in before])
    db.commit()
    db.refresh(t)
    return _out(t)


@router.post("/{task_id}/complete", response_model=TaskOut)
def complete_task(
    task_id: uuid.UUID,
    current: CurrentUser = Depends(require("tasks", "update")),  # noqa: B008
    db: Session = Db,
) -> TaskOut:
    t = _get(db, current, task_id)
    if t.status == "done":
        return _out(t)
    now = datetime.now(UTC)
    db.add(TaskCompletion(task_id=t.id, user_id=current.id, due_at=t.due_at, completed_at=now))
    nxt = (
        next_occurrence_after(t.due_at, t.recurrence, max(t.due_at, now))
        if (t.recurrence and t.due_at)
        else None
    )
    if nxt is not None:
        t.due_at = nxt  # wiederkehrend: bleibt offen, nächste Fälligkeit
        t.completed_at = now
        t.completed_by = current.id
    else:
        t.status = "done"
        t.completed_at = now
        t.completed_by = current.id
    db.commit()
    db.refresh(t)
    return _out(t)


@router.post("/{task_id}/reopen", response_model=TaskOut)
def reopen_task(
    task_id: uuid.UUID,
    current: CurrentUser = Depends(require("tasks", "update")),  # noqa: B008
    db: Session = Db,
) -> TaskOut:
    t = _get(db, current, task_id)
    t.status = "open"
    t.completed_at = None
    t.completed_by = None
    db.commit()
    db.refresh(t)
    return _out(t)


@router.delete("/{task_id}", status_code=204)
def delete_task(
    task_id: uuid.UUID,
    current: CurrentUser = Depends(require("tasks", "delete")),  # noqa: B008
    db: Session = Db,
) -> Response:
    db.delete(_get(db, current, task_id))
    db.commit()
    return Response(status_code=204)
