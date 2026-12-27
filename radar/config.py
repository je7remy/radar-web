"""Configuración leída de variables de entorno (y de .env en desarrollo local)."""
import os
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"'))


_load_dotenv(Path(os.environ.get("RADAR_ENV_FILE", ROOT / ".env")))


def _database_url() -> str:
    if url := os.environ.get("DATABASE_URL"):
        return url
    if host := os.environ.get("POSTGRES_HOST"):
        from sqlalchemy import URL
        return URL.create("postgresql+psycopg", username="radar", password=os.environ["POSTGRES_PASSWORD"],
                          host=host, database="radar").render_as_string(hide_password=False)
    return f"sqlite:///{ROOT / 'radar.db'}"


def _env(name: str, default: str = ""):
    return field(default_factory=lambda: os.environ.get(name) or default)


def _int(name: str, default: int):
    def read() -> int:  # un número mal escrito no debe impedir que RADAR arranque
        value = os.environ.get(name, "").strip()
        return int(value) if value.isdigit() else default
    return field(default_factory=read)


@dataclass
class Settings:
    database_url: str = field(default_factory=_database_url)
    public_url: str = _env("RADAR_PUBLIC_URL", "http://localhost:8000")
    setup_code: str = _env("RADAR_SETUP_CODE")
    contact: str = _env("RADAR_CONTACT", "mailto:admin@example.com")

    youtube_api_key: str = _env("YOUTUBE_API_KEY")
    youtube_api_base: str = _env("YOUTUBE_API_BASE", "https://www.googleapis.com/youtube/v3")
    youtube_feed_base: str = _env("YOUTUBE_FEED_BASE", "https://www.youtube.com/feeds/videos.xml")
    youtube_web_base: str = _env("YOUTUBE_WEB_BASE", "https://www.youtube.com")
    youtube_daily_quota: int = _int("YOUTUBE_DAILY_QUOTA", 10000)
    youtube_interval: int = _int("YOUTUBE_INTERVAL_MINUTES", 10)

    # {path} es "c/Canal" o "user/Usuario". Vacío = exigir un feed propio por canal.
    rumble_feed_template: str = field(default_factory=lambda: os.environ.get(
        "RUMBLE_FEED_TEMPLATE", "https://openrss.org/rumble.com/{path}"))
    rumble_interval: int = _int("RUMBLE_INTERVAL_MINUTES", 30)

    # X cobra por publicación leída; sin token, la plataforma queda desactivada.
    x_bearer_token: str = field(default_factory=lambda: os.environ.get("X_BEARER_TOKEN", "").strip())
    x_feed_template: str = _env("X_FEED_TEMPLATE")  # {path} es "x/usuario"
    x_monthly_posts: int = _int("X_MONTHLY_POSTS", 500)  # tope de gasto: publicaciones leídas al mes
    x_api_base: str = _env("X_API_BASE", "https://api.x.com/2")
    x_interval: int = _int("X_INTERVAL_MINUTES", 60)

    vapid_private_key: str = _env("VAPID_PRIVATE_KEY")
    vapid_public_key: str = _env("VAPID_PUBLIC_KEY")

    # Solo para las pruebas automáticas: permite feeds y push en 127.0.0.1.
    allow_private_hosts: bool = field(
        default_factory=lambda: os.environ.get("RADAR_ALLOW_PRIVATE_HOSTS") == "1")

    @property
    def secure_cookies(self) -> bool:
        return self.public_url.startswith("https://")


settings = Settings()
