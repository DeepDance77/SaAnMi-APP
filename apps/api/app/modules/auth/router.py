"""Endpunkte /api/v1/auth/*.

Web-Browser: Das Refresh-Token liegt in einem HttpOnly-Cookie (für JavaScript
unsichtbar). Die Erneuerung verlangt zusätzlich den Header X-SaAnMi-Client: web.
Zusammen mit SameSite=Strict schützt das vor CSRF.
iOS/Android: Das Refresh-Token kommt im Antworttext und wird von der App im
sicheren Speicher (Keychain/Keystore) abgelegt.
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.ratelimit import client_ip, enforce, login_limiter, refresh_limiter
from app.db.session import get_db
from app.modules.auth import service
from app.modules.auth.deps import CurrentUser, get_current_user
from app.modules.users.schemas import UserMe
from app.modules.users.service import ServiceError, to_me

router = APIRouter(prefix="/auth", tags=["auth"])

REFRESH_COOKIE = "saanmi_refresh"
COOKIE_PATH = "/api/v1/auth"
WEB_CLIENT_HEADER = "x-saanmi-client"


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    login: str = Field(min_length=1, max_length=254, description="Benutzername oder E-Mail")
    password: str = Field(min_length=1, max_length=128)
    client: Literal["web", "native"] = "native"
    device_name: str | None = Field(default=None, max_length=100)


class RefreshRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    refresh_token: str | None = Field(default=None, max_length=200)


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105 (kein Geheimnis)
    expires_in: int
    refresh_token: str | None = None  # nur für iOS/Android
    user: UserMe


def _set_cookie(response: Response, token: str) -> None:
    s = get_settings()
    response.set_cookie(
        REFRESH_COOKIE,
        token,
        max_age=s.refresh_token_days * 86400,
        path=COOKIE_PATH,
        httponly=True,
        secure=s.refresh_cookie_secure,
        samesite="strict",
    )


def _clear_cookie(response: Response) -> None:
    s = get_settings()
    response.delete_cookie(
        REFRESH_COOKIE,
        path=COOKIE_PATH,
        httponly=True,
        secure=s.refresh_cookie_secure,
        samesite="strict",
    )


def _respond(issued: service.IssuedTokens, response: Response, client: str) -> TokenResponse:
    body = TokenResponse(
        access_token=issued.access_token, expires_in=issued.expires_in, user=to_me(issued.user)
    )
    if client == "web":
        if issued.refresh_token:  # leer = paralleler Tab, Cookie bleibt unverändert
            _set_cookie(response, issued.refresh_token)
    else:
        body.refresh_token = issued.refresh_token
    return body


def _raise(e: ServiceError, response: Response | None = None) -> None:
    raise HTTPException(e.status_code, detail=e.message) from e


@router.post("/login", response_model=TokenResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),  # noqa: B008
) -> TokenResponse:
    enforce(login_limiter, client_ip(request))
    try:
        issued = service.login(
            db,
            request,
            login=payload.login,
            password=payload.password,
            client_type=payload.client,
            device_name=payload.device_name,
        )
    except ServiceError as e:
        _raise(e)
    return _respond(issued, response, payload.client)


@router.post("/refresh", response_model=TokenResponse)
def refresh(
    request: Request,
    response: Response,
    payload: RefreshRequest | None = None,
    db: Session = Depends(get_db),  # noqa: B008
) -> TokenResponse:
    enforce(refresh_limiter, client_ip(request))
    is_web = request.headers.get(WEB_CLIENT_HEADER) == "web"
    token = request.cookies.get(REFRESH_COOKIE) if is_web else (payload and payload.refresh_token)
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Nicht angemeldet.")
    try:
        issued = service.refresh(db, request, token, web=is_web)
    except ServiceError as e:
        if is_web:
            # Ungültiges Cookie entfernen; Header direkt am Fehler setzen
            raise HTTPException(
                e.status_code,
                detail=e.message,
                headers={
                    "set-cookie": f"{REFRESH_COOKIE}=; Max-Age=0; Path={COOKIE_PATH}; "
                    "HttpOnly; SameSite=strict"
                },
            ) from e
        _raise(e)
    return _respond(issued, response, "web" if is_web else "native")


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    request: Request,
    response: Response,
    current: CurrentUser = Depends(get_current_user),  # noqa: B008
    db: Session = Depends(get_db),  # noqa: B008
) -> Response:
    service.logout(db, request, current.session)
    response.status_code = status.HTTP_204_NO_CONTENT
    _clear_cookie(response)
    return response
