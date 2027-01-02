from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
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
    web_url: str = "http://localhost:3000"
    cors_origins: str = ""  # other sites that may use the API, besides web_url

    # Set both to keep files in Supabase Storage. Otherwise they go to storage_dir.
    supabase_url: str = ""
    supabase_secret_key: str = ""
    supabase_bucket: str = "documents"
    # Set both to offer "Continue with Google".
    google_client_id: str = ""
    google_client_secret: str = ""

    # Encrypts the keys of authenticator apps. Without it, two-step login offers passkeys only.
    secret_key: str = ""

    # People can connect a domain of their own once this is set. The website needs settings too.
    custom_domain_api_key: str = ""
    # For all people together. The free plan of Custom Domain API allows 25 in an account.
    max_own_domains: int = 25
    # The other way: our own server with Caddy. Its name, which people's domains lead to.
    caddy_host: str = ""
    max_caddy_domains: int = 200

    session_days: int = 30
    admin_emails: str = ""  # who may open the Feedback page, separated by commas

    gemini_api_key: str = ""
    groq_api_key: str = ""
    megaseek_api_key: str = ""  # DeepSeek: a choice in the chat, a backup for connected apps
    utility_model: str = "gemini-3.5-flash-lite"
    embed_model: str = "gemini-embedding-2"

    max_file_mb: int = 10
    max_pages: int = 700
    max_files: int = 20
    daily_request_limit: int = 200
    daily_token_limit: int = 300_000
    chat_per_minute: int = 20
    auth_per_minute: int = 20
    # Pause between words in offline mode, so the reply reads like a stream.
    offline_word_delay: float = 0.012

    # Channels in Discord that hear about problems. Without the second, the first gets everything.
    discord_errors_webhook: str = ""
    discord_warnings_webhook: str = ""
    # The plan of the database allows this much. A warning comes at 80%.
    database_limit_mb: int = 500

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""

    @field_validator("database_url")
    @classmethod
    def _async_driver(cls, url: str) -> str:
        """Accept the address as hosts such as Supabase show it."""
        _, separator, rest = url.partition("://")
        return f"postgresql+asyncpg{separator}{rest}".replace("sslmode=", "ssl=")

    @field_validator("caddy_host")
    @classmethod
    def _only_a_name(cls, host: str) -> str:
        return host.strip().lower().removeprefix("https://").rstrip("/.")

    @field_validator("web_url", "supabase_url")
    @classmethod
    def _no_slash(cls, url: str) -> str:
        return url.rstrip("/")

    @property
    def origins(self) -> list[str]:
        others = [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]
        return [self.web_url, *others]

    def is_admin(self, email: str) -> bool:
        admins = {address.strip().lower() for address in self.admin_emails.split(",")}
        return email.lower() in admins - {""}

    @property
    def cookie_secure(self) -> bool:
        return self.web_url.startswith("https://")

    @property
    def sends_email(self) -> bool:
        return bool(self.smtp_host)

    @property
    def cloud_storage(self) -> bool:
        return bool(self.supabase_url and self.supabase_secret_key)

    @property
    def google_sign_in(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret)

    @property
    def domain_providers(self) -> dict[str, int]:
        """The ways to connect a domain that are on, each with how many domains it may have."""
        found = {}
        if self.custom_domain_api_key:
            found["hosted"] = self.max_own_domains
        if self.caddy_host:
            found["caddy"] = self.max_caddy_domains
        return found

    @property
    def own_domains(self) -> bool:
        return bool(self.domain_providers)

    @property
    def ai_mode(self) -> str:
        return "gemini" if self.gemini_api_key else "offline"

    @property
    def max_file_bytes(self) -> int:
        return self.max_file_mb * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    return Settings()
