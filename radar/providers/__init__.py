from urllib.parse import urlsplit

from .base import Channel, FetchResult, Item, Provider, ProviderError
from .rumble import Rumble
from .x import HOSTS as X_HOSTS
from .x import X
from .youtube import YouTube

PROVIDERS: dict[str, Provider] = {p.key: p for p in (YouTube(), Rumble(), X())}


def detect(raw: str) -> Provider:
    """Elige la plataforma por lo que se pegó; un @nombre o un identificador UC es de YouTube."""
    raw = raw.strip()
    host = (urlsplit(raw if "://" in raw else f"https://{raw}").hostname or "").lower()
    if host in X_HOSTS:
        return PROVIDERS["x"]
    return PROVIDERS["rumble" if host in ("rumble.com", "www.rumble.com") else "youtube"]
