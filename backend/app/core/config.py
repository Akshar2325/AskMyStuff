from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(BACKEND_DIR.parent / ".env", BACKEND_DIR / ".env"),
        env_ignore_empty=True,
        extra="ignore",
    )

    database_url: str = "postgresql+asyncpg://askmystuff:askmystuff@localhost:5433/askmystuff"
    storage_dir: Path = BACKEND_DIR / "data" / "files"
    cors_origins: str = "http://localhost:3000"
    web_url: str = "http://localhost:3000"
    cookie_secure: bool = False
    session_days: int = 30

    gemini_api_key: str = ""
    groq_api_key: str = ""
    chat_model: str = "gemini-3.8-flash"
    chat_fallback_models: str = "gemini-3.5-flash-lite,groq:openai/gpt-oss-120b"
    utility_model: str = "gemini-3.5-flash-lite"
    embed_model: str = "gemini-embedding-2"

    max_file_mb: int = 10
    max_pages: int = 200
    max_files: int = 20
    daily_request_limit: int = 200
    daily_token_limit: int = 300_000
    chat_per_minute: int = 20
    auth_per_minute: int = 20
    # Pause between words in offline mode, so the reply reads like a stream.
    offline_word_delay: float = 0.012

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""

    @property
    def origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]

    @property
    def ai_mode(self) -> str:
        return "gemini" if self.gemini_api_key else "offline"

    @property
    def max_file_bytes(self) -> int:
        return self.max_file_mb * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    return Settings()
