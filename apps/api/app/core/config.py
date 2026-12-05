"""Zentrale Konfiguration. Alle Werte kommen aus Umgebungsvariablen (.env).

Im Quellcode stehen keine Geheimnisse. In Produktion verweigert die Anwendung
den Start, wenn unsichere Platzhalter gesetzt sind.
"""

from functools import lru_cache
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

_PLACEHOLDER_MARK = "CHANGE_ME"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    saanmi_env: Literal["development", "test", "production"] = "development"
    app_name: str = "SaAnMi APP"
    tz: str = "Europe/Berlin"

    database_url: str = "postgresql+psycopg://saanmi:saanmi@localhost:5432/saanmi"
    secret_key: str = Field(default="dev-only-insecure-secret-key-change-me-0000")
    cors_origins: Annotated[list[str], NoDecode] = Field(default_factory=list)

    upload_dir: str = "./data/uploads"
    max_upload_mb: int = 25
    max_avatar_mb: int = 10

    # Anmeldung und Sitzungen (Phase 2)
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    login_max_failures: int = 5  # danach wird das Konto vorübergehend gesperrt
    login_lockout_minutes: int = 15
    # Secure-Cookie nur über HTTPS; in der lokalen Entwicklung (http) abschaltbar
    cookie_secure: bool | None = None

    # Push und Hintergrunddienst (Phase 4)
    expo_push_url: str = "https://exp.host/--/api/v2/push/send"
    expo_receipts_url: str = "https://exp.host/--/api/v2/push/getReceipts"
    # Optional: Zugriffstoken, falls im Expo-Konto "Enhanced Security for Push" aktiv ist
    expo_access_token: str | None = None
    worker_interval_seconds: int = 30
    # So weit schaut der Worker zurück, um nach einer Unterbrechung Erinnerungen nachzuholen
    worker_lookback_minutes: int = 15

    # Family Locator (Phase 6): Adresssuche über Nominatim (OpenStreetMap).
    # Nutzungsrichtlinie: max. 1 Anfrage/Sekunde, eigene Kennung, Zwischenspeicher, keine
    # Autovervollständigung. Leer = Adresssuche abgeschaltet (Orte dann über die Karte setzen).
    geocoder_url: str = "https://nominatim.openstreetmap.org/search"
    geocoder_user_agent: str = "SaAnMi-APP/0.6 (private Familien-App)"

    # Web-Push (Phase 6.1): kostenlos, auch für iPhones (Web-App auf dem Home-Bildschirm,
    # iOS 16.4+), ohne Apple Developer Program. Schlüssel erzeugen: python -m app.cli vapid-keys
    # Leer = Web-Push abgeschaltet.
    # Chat: Nachrichten verschwinden nach dieser Zeit – auch auf dem Server (Worker löscht sie)
    message_retention_hours: int = 72
    # Familienkarte (Standortfreigabe): seit 0.12.0 nicht mehr in der App. Der Server-Teil bleibt
    # im Code, ist aber abgeschaltet – die Endpunkte /location/* gibt es dann nicht.
    locator_enabled: bool = False
    # Seit 0.14.0 ebenfalls nicht mehr in der App: Dokumente, Galerie, Haushaltsbudget.
    # Code und Tabellen bleiben, die Endpunkte gibt es nur, wenn eingeschaltet.
    documents_enabled: bool = False
    gallery_enabled: bool = False
    budget_enabled: bool = False
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = ""  # Kontakt für die Push-Dienste, z. B. mailto:admin@example.de

    @property
    def web_push_enabled(self) -> bool:
        return bool(self.vapid_public_key and self.vapid_private_key and self.vapid_subject)

    @property
    def refresh_cookie_secure(self) -> bool:
        return self.is_production if self.cookie_secure is None else self.cookie_secure

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [o.strip() for o in value.split(",") if o.strip()]
        return value

    @model_validator(mode="after")
    def _production_must_be_secure(self) -> "Settings":
        if self.saanmi_env == "production":
            problems = []
            if len(self.secret_key) < 32 or _PLACEHOLDER_MARK in self.secret_key.upper():
                problems.append("SECRET_KEY ist zu kurz oder ein Platzhalter")
            if _PLACEHOLDER_MARK in self.database_url.upper():
                problems.append("DATABASE_URL enthält einen Platzhalter")
            if "*" in self.cors_origins:
                problems.append("CORS_ORIGINS darf in Produktion nicht '*' sein")
            if problems:
                raise ValueError("Unsichere Produktionskonfiguration: " + "; ".join(problems))
        return self

    @property
    def is_production(self) -> bool:
        return self.saanmi_env == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
