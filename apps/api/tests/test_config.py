import pytest
from pydantic import ValidationError

from app.core.config import Settings

STRONG_SECRET = "x" * 48


def test_cors_origins_werden_aus_kommaliste_gelesen(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "https://a.example, https://b.example ,")
    s = Settings()
    assert s.cors_origins == ["https://a.example", "https://b.example"]


def test_produktion_lehnt_platzhalter_secret_ab():
    with pytest.raises(ValidationError, match="SECRET_KEY"):
        Settings(
            saanmi_env="production",
            secret_key="CHANGE_ME_GENERATE_WITH_OPENSSL_RAND_BASE64_48",
            database_url="postgresql+psycopg://u:pw@db/x",
        )


def test_produktion_lehnt_kurzes_secret_ab():
    with pytest.raises(ValidationError, match="SECRET_KEY"):
        Settings(saanmi_env="production", secret_key="kurz", database_url="postgresql://u:p@db/x")


def test_produktion_lehnt_platzhalter_db_passwort_ab():
    with pytest.raises(ValidationError, match="DATABASE_URL"):
        Settings(
            saanmi_env="production",
            secret_key=STRONG_SECRET,
            database_url="postgresql+psycopg://saanmi:CHANGE_ME_STRONG_DB_PASSWORD@db/saanmi",
        )


def test_produktion_lehnt_cors_wildcard_ab():
    with pytest.raises(ValidationError, match="CORS"):
        Settings(
            saanmi_env="production",
            secret_key=STRONG_SECRET,
            database_url="postgresql://u:p@db/x",
            cors_origins=["*"],
        )


def test_gueltige_produktionskonfiguration():
    s = Settings(
        saanmi_env="production",
        secret_key=STRONG_SECRET,
        database_url="postgresql+psycopg://u:sicher@db/saanmi",
        cors_origins=["https://familie.example"],
    )
    assert s.is_production
