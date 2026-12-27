"""Rumble: solo mediante feeds, nunca consultando rumble.com.

Sus condiciones prohíben el software automatizado sin permiso escrito y no publica RSS por canal.
Se usa el feed que indique el usuario (el MRSS del creador, RSS.app...) o, si no indica ninguno,
el servicio público configurado en RUMBLE_FEED_TEMPLATE.
"""
import re
from urllib.parse import quote, unquote, urlsplit

from ..config import settings
from . import feeds
from .base import Channel, FetchResult, Item, Provider, ProviderError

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
        if not feed_url:
            if not settings.rumble_feed_template:
                raise ProviderError("Indica también la dirección del feed RSS de este canal")
            feed_url = settings.rumble_feed_template.replace("{path}", path)
        elif (urlsplit(feed_url).hostname or "").lower() in ("rumble.com", "www.rumble.com"):
            raise ProviderError("Eso es una página de Rumble, no un feed. Rumble no permite consultas automáticas")
        return Channel(external_id=f"{kind}/{name.lower()}", name=name,
                       url=f"https://rumble.com/{path}", feed_url=feed_url)

    def fetch(self, source) -> FetchResult:
        res, feed = feeds.download(source.feed_url, source.etag, source.last_modified)
        if feed is None:
            return FetchResult([], "feed", not_modified=True, etag=source.etag, last_modified=source.last_modified)
        items = []
        for entry in feed.entries:
            if not entry.link.startswith(("https://", "http://")):
                continue
            # El código del video no cambia aunque se edite el título o se cambie de proveedor de feed.
            match = VIDEO.search(urlsplit(entry.link).path)
            items.append(Item(match.group(1) if match else entry.guid[:300], entry.title or "Sin título",
                              entry.link, entry.published, entry.image))
        return FetchResult(items, "feed", avatar_url=feed.image,
                           etag=res.headers.get("etag"), last_modified=res.headers.get("last-modified"))
