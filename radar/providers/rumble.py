"""Rumble: solo mediante feeds, nunca consultando rumble.com.

Sus condiciones prohíben el software automatizado sin permiso escrito y no publica RSS por canal.
Se usa el feed que indique el usuario (el MRSS del creador, RSS.app...) o, si no indica ninguno,
el servicio público configurado en RUMBLE_FEED_TEMPLATE.
"""
import re
from urllib.parse import quote, unquote, urlsplit

from ..config import settings
from . import feeds
from .base import Channel, FetchResult, Provider, ProviderError

NAME = re.compile(r"\w[\w.-]{0,99}")
VIDEO = re.compile(r"/(v[0-9a-z]{4,12})(?:-|\.html|$)")


def parse_input(raw: str) -> tuple[str, str]:
    raw = raw.strip()
    parts = urlsplit(raw if "://" in raw else f"https://{raw}")
    if (parts.hostname or "").lower() not in ("rumble.com", "www.rumble.com"):
        raise ProviderError("Eso no parece un enlace de canal de Rumble")
    path = [unquote(p) for p in parts.path.split("/") if p]
    if len(path) >= 2 and path[0] in ("c", "user") and NAME.fullmatch(path[1]):
        return path[0], path[1]
    raise ProviderError("Pega el enlace del canal (rumble.com/c/Nombre o rumble.com/user/Nombre)")


class Rumble(Provider):
    key = "rumble"
    name = "Rumble"
    min_interval = 15

    @property
    def default_interval(self) -> int:
        return settings.rumble_interval

    def resolve(self, raw: str, feed_url: str | None = None) -> Channel:
        kind, name = parse_input(raw)
        path = f"{kind}/{quote(name)}"
        if feed_url and (urlsplit(feed_url).hostname or "").lower() in ("rumble.com", "www.rumble.com"):
            raise ProviderError("Eso es una página de Rumble, no un feed. Rumble no permite consultas automáticas")
        if not feed_url and not settings.rumble_feed_template:
            raise ProviderError("Indica también la dirección del feed RSS de este canal")
        # Sin feed propio no se guarda ninguno: se usa la plantilla vigente en cada consulta.
        return Channel(external_id=f"{kind}/{name.lower()}", name=name, url=f"https://rumble.com/{path}", feed_url=feed_url)

    def fetch(self, source) -> FetchResult:
        url = source.feed_url
        if not url or url.startswith("https://openrss.org/rumble.com/"):  # las primeras altas guardaban la plantilla
            if not settings.rumble_feed_template:
                raise ProviderError("Este canal necesita un feed propio", retryable=True)
            url = settings.rumble_feed_template.replace("{path}", urlsplit(source.url).path.strip("/"))
        return feeds.fetch_items(source, url, VIDEO)
