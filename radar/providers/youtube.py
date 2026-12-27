"""YouTube: API oficial como vía principal y RSS como respaldo.

- Con YOUTUBE_API_KEY: playlistItems.list sobre la lista de subidas (1 unidad por consulta).
- Sin clave, o si la API falla: feed RSS público, que en 2026 sufre caídas frecuentes con 404.
"""
import html
import math
import re
import threading
from collections.abc import Iterable
from urllib.parse import quote, unquote, urlsplit

import httpx

from .. import net
from ..config import settings
from . import feeds
from .base import Channel, FetchResult, Item, Provider, ProviderError

DORMANT_FACTOR = 3
CHANNEL_ID = re.compile(r"UC[\w-]{22}")
HANDLE = re.compile(r"@[^\s/?#@]{2,60}")
HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"}
FEED_LINK = re.compile(r'feeds/videos\.xml\?channel_id=(UC[\w-]{22})')
CANONICAL = re.compile(r'<link rel="canonical" href="https://www\.youtube\.com/channel/(UC[\w-]{22})"')
OG_TITLE = re.compile(r'<meta property="og:title" content="([^"]{1,200})"')
OG_ABOUT = re.compile(r'<meta property="og:description" content="([^"]{1,2000})"')
PAGE_HANDLE = re.compile(r'"(?:canonicalBaseUrl|vanityChannelUrl)":"(?:https?://www\.youtube\.com)?/(@[^"/]{2,60})"')
CUSTOM = re.compile(r"[\w.-]{1,60}")
PARTS = "snippet,contentDetails,topicDetails"
OG_IMAGE = re.compile(r'<meta property="og:image" content="(https://[^"]+)"')
YT = "{http://www.youtube.com/xml/schemas/2015}"


def parse_input(raw: str) -> tuple[str, str]:
    """Devuelve ("id" | "handle" | "username" | "custom", valor)."""
    raw = raw.strip()
    if CHANNEL_ID.fullmatch(raw):
        return "id", raw
    if HANDLE.fullmatch(raw):
        return "handle", raw
    parts = urlsplit(raw if "://" in raw else f"https://{raw}")
    if (parts.hostname or "").lower() not in HOSTS:
        raise ProviderError("Eso no parece un enlace de canal de YouTube")
    path = [unquote(p) for p in parts.path.split("/") if p]
    if path and HANDLE.fullmatch(path[0]):
        return "handle", path[0]
    if len(path) >= 2 and path[0] == "channel" and CHANNEL_ID.fullmatch(path[1]):
        return "id", path[1]
    if len(path) >= 2 and path[0] == "user":
        return "username", path[1]
    if len(path) >= 2 and path[0] == "c" and CUSTOM.fullmatch(path[1]):
        return "custom", path[1]
    raise ProviderError("Pega el enlace del canal (youtube.com/@nombre), no el de un video")


def _thumb(thumbs: dict) -> str | None:
    for size in ("medium", "high", "standard", "default"):
        if size in thumbs:
            return thumbs[size].get("url")
    return None


class YouTube(Provider):
    key = "youtube"
    name = "YouTube"
    min_interval = 5

    def __init__(self):
        self._lock, self._units = threading.Lock(), 0
        self.api_paused = False  # cuota casi agotada: hasta mañana se usa el RSS

    def drain_usage(self) -> int:
        """Unidades gastadas desde la última llamada (búsquedas aparte: tienen su propio cupo)."""
        with self._lock:
            units, self._units = self._units, 0
        return units

    def _spend(self, units: int) -> None:
        with self._lock:
            self._units += units

    @property
    def supports_search(self) -> bool:
        return bool(settings.youtube_api_key)

    @property
    def default_interval(self) -> int:
        return settings.youtube_interval

    def interval_for(self, source, load: float, dormant: bool = False) -> int:
        wanted = super().interval_for(source, load)
        if not settings.youtube_api_key:
            return wanted
        # Con muchos canales se espacian las consultas para no pasar del 80 % de la cuota diaria.
        # Los que llevan un mes sin publicar esperan el triple y dejan sitio a los activos.
        by_quota = math.ceil(load * 1440 / (settings.youtube_daily_quota * 0.8))
        return max(wanted, by_quota * (DORMANT_FACTOR if dormant else 1)) if by_quota > wanted else wanted

    @staticmethod
    def channel_id(raw: str) -> str | None:
        """Identificador UC… si el enlace ya lo lleva."""
        kind, value = parse_input(raw)
        return value if kind == "id" else None

    @staticmethod
    def accepts(raw: str) -> bool:
        """¿Es un enlace o identificador de canal, y no un texto para buscar?"""
        if not re.search(r"[/@]|^UC[\w-]{22}$", raw.strip()):
            return False
        parse_input(raw)  # un enlace que no es de canal se rechaza con su explicación
        return True

    # --- API oficial ---

    def _api(self, resource: str, **params) -> dict:
        if resource != "search":
            self._spend(1)
        try:
            res = net.get(f"{settings.youtube_api_base}/{resource}",
                          params={**params, "key": settings.youtube_api_key})
        except httpx.HTTPError:
            raise ProviderError("No hay conexión con la API de YouTube", retryable=True)
        try:
            data = res.json()
        except ValueError:
            data = {}
        if res.status_code == 200:
            return data
        error = data.get("error", {}) if isinstance(data, dict) else {}
        reason = next((e.get("reason") for e in error.get("errors", [])), "")
        if reason in ("quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded"):
            if resource != "search" and reason != "rateLimitExceeded":
                self._spend(settings.youtube_daily_quota)
                self.api_paused = True
            raise ProviderError("Se agotó la cuota diaria de la API de YouTube", retryable=True, retry_after=3600)
        if reason == "playlistNotFound":
            raise ProviderError("YouTube no encuentra las subidas de este canal")
        if res.status_code in (400, 401, 403):
            raise ProviderError("YouTube rechazó la clave de API; revisa YOUTUBE_API_KEY", retryable=True)
        raise ProviderError(f"La API de YouTube respondió {res.status_code}", retryable=True)

    @staticmethod
    def _channel(data: dict) -> Channel:
        snippet = data["snippet"]
        return Channel(
            external_id=data["id"], name=snippet["title"],
            url=f"https://www.youtube.com/channel/{data['id']}",
            avatar_url=_thumb(snippet.get("thumbnails", {})),
            extra={"uploads": data.get("contentDetails", {}).get("relatedPlaylists", {}).get("uploads"),
                   "handle": snippet.get("customUrl"), "about": snippet.get("description", "")[:1500],
                   "topics": data.get("topicDetails", {}).get("topicCategories", [])},
        )

    def resolve(self, raw: str, feed_url: str | None = None) -> Channel:
        kind, value = parse_input(raw)
        if settings.youtube_api_key and kind != "custom":  # la API no busca por dirección antigua (/c/…)
            param = {"id": "id", "handle": "forHandle", "username": "forUsername"}[kind]
            found = self._api("channels", part=PARTS, **{param: value}).get("items")
            if not found:
                raise ProviderError("YouTube no encuentra ese canal")
            return self._channel(found[0])
        try:
            channel = self._discover(kind, value)
        except ProviderError:
            if kind != "id":
                raise
            return self.offline(value)  # el identificador basta; el nombre llegará con la primera lectura
        return channel if kind != "id" or channel.external_id == value else self.offline(value)

    def _discover(self, kind: str, value: str) -> Channel:
        """Autodescubrimiento de RSS: la página del canal enlaza su propio feed, que lleva el identificador."""
        path = {"handle": "", "id": "channel/", "username": "user/", "custom": "c/"}[kind] + quote(value, safe="@")
        try:
            res = net.get(f"{settings.youtube_web_base}/{path}", headers={"Accept-Language": "es"})
        except httpx.HTTPError:
            raise ProviderError("No hay conexión con YouTube", retryable=True)
        if res.status_code == 404:
            raise ProviderError("YouTube no encuentra ese canal")
        page = res.text
        found = FEED_LINK.search(page) or CANONICAL.search(page)
        if res.status_code != 200 or not found:
            raise ProviderError("YouTube no dejó ver el identificador del canal. Pega el que empieza por UC "
                                "(en el canal: descripción, Compartir canal, Copiar ID)")
        channel = self.offline(found.group(1))
        if title := OG_TITLE.search(page):
            channel.name = html.unescape(title.group(1))
        if image := OG_IMAGE.search(page):
            channel.avatar_url = html.unescape(image.group(1))
        if about := OG_ABOUT.search(page):
            channel.extra["about"] = html.unescape(about.group(1))[:1500]
        if kind == "handle":
            channel.extra["handle"] = value
        elif (found := PAGE_HANDLE.search(page)) and HANDLE.fullmatch(handle := unquote(found.group(1))):
            channel.extra["handle"] = handle
        return channel

    def offline(self, raw: str, feed_url: str | None = None) -> Channel:
        kind, value = parse_input(raw)
        if kind != "id":
            raise ProviderError("Usa el enlace con el identificador (youtube.com/channel/UC…)")
        return Channel(external_id=value, name=value, url=f"https://www.youtube.com/channel/{value}")

    def search(self, query: str) -> list[Channel]:
        if not settings.youtube_api_key:
            raise ProviderError("La búsqueda de canales necesita YOUTUBE_API_KEY")
        data = self._api("search", part="snippet", type="channel", q=query, maxResults=15)
        return [Channel(external_id=i["id"]["channelId"], name=html.unescape(i["snippet"]["title"]),
                        url=f"https://www.youtube.com/channel/{i['id']['channelId']}",
                        avatar_url=_thumb(i["snippet"].get("thumbnails", {})),
                        extra={"about": html.unescape(i["snippet"].get("description", ""))})
                for i in data.get("items", []) if i.get("id", {}).get("channelId")]

    def fetch(self, source) -> FetchResult:
        if not settings.youtube_api_key:
            return self._fetch_feed(source)
        if self.api_paused:
            try:
                return self._fetch_feed(source)
            except ProviderError:
                return self._fetch_api(source)  # último recurso: la reserva del 5 %
        try:
            return self._fetch_api(source)
        except ProviderError as api_error:
            if not api_error.retryable:
                raise
            try:
                return self._fetch_feed(source)
            except ProviderError:
                raise api_error  # el motivo original es más útil que el del respaldo

    def refresh(self, ids: Iterable[str]) -> dict[str, Channel]:
        """Nombre y avatar actuales. Una sola unidad por cada 50 canales."""
        ids, found = list(ids), {}
        for start in range(0, len(ids), 50):
            data = self._api("channels", part=PARTS, id=",".join(ids[start:start + 50]), maxResults=50)
            found.update({c["id"]: self._channel(c) for c in data.get("items", [])})
        return found

    def _fetch_api(self, source) -> FetchResult:
        # La lista de subidas de UCxxxx es UUxxxx; se prefiere la que devolvió la API.
        uploads = (source.extra or {}).get("uploads") or "UU" + source.external_id[2:]
        data = self._api("playlistItems", part="snippet,contentDetails", playlistId=uploads, maxResults=50)
        items = []
        for entry in data.get("items", []):
            video_id = entry.get("contentDetails", {}).get("videoId")
            if not video_id:
                continue
            snippet = entry["snippet"]
            published = entry["contentDetails"].get("videoPublishedAt")
            if not published and snippet["title"] in ("Private video", "Deleted video"):
                continue
            items.append(Item(
                external_id=video_id, title=snippet["title"],
                url=f"https://www.youtube.com/watch?v={video_id}",
                published_at=feeds.parse_date(published or snippet.get("publishedAt")),
                thumbnail_url=_thumb(snippet.get("thumbnails", {})), summary=snippet.get("description", "")[:300],
            ))
        avatar = None
        if not source.avatar_url:  # fuentes importadas sin pasar por resolve
            found = self._api("channels", part="snippet", id=source.external_id).get("items")
            avatar = _thumb(found[0]["snippet"].get("thumbnails", {})) if found else None
        return FetchResult(items=items, method="api", avatar_url=avatar)

    def _fetch_feed(self, source) -> FetchResult:
        url = f"{settings.youtube_feed_base}?channel_id={source.external_id}"
        try:
            res, feed = feeds.download(url, source.etag, source.last_modified)
        except ProviderError as exc:
            if "404" in str(exc):
                raise ProviderError("El RSS de YouTube respondió 404: caída temporal del servicio o "
                                    "identificador incorrecto", retryable=True)
            raise
        if feed is None:
            return FetchResult([], "rss", not_modified=True, etag=source.etag, last_modified=source.last_modified)
        items = []
        for entry in feed.entries:
            video_id = entry.node.findtext(f"{YT}videoId")
            if video_id:
                items.append(Item(video_id, entry.title, f"https://www.youtube.com/watch?v={video_id}",
                                  entry.published, entry.image, summary=entry.summary))
        return FetchResult(items, "rss", channel_name=feed.title or None,
                           etag=res.headers.get("etag"), last_modified=res.headers.get("last-modified"))
