"""Rumble: solo mediante feeds, nunca consultando rumble.com.

Sus condiciones prohíben el software automatizado sin permiso escrito y no publica RSS por canal.
Se usa el feed que indique el usuario (el MRSS del creador, RSS.app...) o, si no indica ninguno,
el servicio público configurado en RUMBLE_FEED_TEMPLATE.
"""
import re
from urllib.parse import quote, unquote, urlsplit

from ..config import settings
from ..core import FEED, REMINDER
from . import feeds
from .base import Channel, FetchResult, Provider, ProviderError

DEFAULT_TEMPLATE = "https://openrss.org/rumble.com/{path}"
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

    def mode(self, feed_url: str | None = None, verified: bool = False) -> str:
        own_template = settings.rumble_feed_template not in ("", DEFAULT_TEMPLATE)
        # Open RSS solo sirve los canales que ya conoce: cuenta como feed cuando ha respondido alguna vez.
        return FEED if self.own_feed(feed_url) or own_template or verified else REMINDER

    @staticmethod
    def own_feed(feed_url: str | None) -> bool:
        # Una dirección de Open RSS con token sí es propia; sin él, es la plantilla de siempre.
        return bool(feed_url) and ("?" in feed_url or not feed_url.startswith("https://openrss.org/rumble.com/"))

    @property
    def default_interval(self) -> int:
        return settings.rumble_interval

    def resolve(self, raw: str, feed_url: str | None = None) -> Channel:
        kind, name = parse_input(raw)
        path = f"{kind}/{quote(name)}"
        if feed_url and (urlsplit(feed_url).hostname or "").lower() in ("rumble.com", "www.rumble.com"):
            raise ProviderError("Eso es una página de Rumble, no un feed. Rumble no permite consultas automáticas")
        # Sin feed propio no se guarda ninguno: se usa la plantilla vigente en cada consulta.
        return Channel(external_id=f"{kind}/{name.lower()}", name=name, url=f"https://rumble.com/{path}", feed_url=feed_url)

    def fetch(self, source) -> FetchResult:
        url = source.feed_url
        if not self.own_feed(url):  # las primeras altas guardaban la plantilla
            if not settings.rumble_feed_template:
                raise ProviderError("Este canal necesita un feed propio", retryable=True)
            url = feeds.from_template("RUMBLE_FEED_TEMPLATE", settings.rumble_feed_template, urlsplit(source.url).path.strip("/"))
        return feeds.fetch_items(source, url, VIDEO)
