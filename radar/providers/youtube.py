"""YouTube: API oficial como vía principal y RSS como respaldo.

- Con YOUTUBE_API_KEY: playlistItems.list sobre la lista de subidas (1 unidad por consulta).
- Sin clave, o si la API falla: feed RSS público, que en 2026 sufre caídas frecuentes con 404.
"""
import math
import re
from urllib.parse import unquote, urlsplit

import httpx

from .. import net
from ..config import settings
from . import feeds
from .base import Channel, FetchResult, Item, Provider, ProviderError

CHANNEL_ID = re.compile(r"UC[\w-]{22}")
HANDLE = re.compile(r"@[^\s/?#@]{2,60}")
HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com"}
YT = "{http://www.youtube.com/xml/schemas/2015}"


def parse_input(raw: str) -> tuple[str, str]:
    """Devuelve ("id" | "handle" | "username", valor)."""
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

    @property
    def supports_search(self) -> bool:
        return bool(settings.youtube_api_key)

    @property
    def default_interval(self) -> int:
        return settings.youtube_interval

    def interval_for(self, source, active_sources: int) -> int:
        wanted = super().interval_for(source, active_sources)
        if not settings.youtube_api_key:
            return wanted
        # Con muchos canales se espacian las consultas para no pasar del 80 % de la cuota diaria.
        by_quota = math.ceil(active_sources * 1440 / (settings.youtube_daily_quota * 0.8))
        return max(wanted, by_quota)

    # --- API oficial ---

    def _api(self, resource: str, **params) -> dict:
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
            extra={"uploads": data.get("contentDetails", {}).get("relatedPlaylists", {}).get("uploads")},
        )

    def resolve(self, raw: str, feed_url: str | None = None) -> Channel:
        kind, value = parse_input(raw)
        if settings.youtube_api_key:
            param = {"id": "id", "handle": "forHandle", "username": "forUsername"}[kind]
            found = self._api("channels", part="snippet,contentDetails", **{param: value}).get("items")
            if not found:
                raise ProviderError("YouTube no encuentra ese canal")
            return self._channel(found[0])
        if kind != "id":
            raise ProviderError("Para agregar por @nombre hace falta YOUTUBE_API_KEY. Sin ella, pega el "
                                "identificador del canal, que empieza por UC")
        return self.offline(value)

    def offline(self, raw: str) -> Channel:
        kind, value = parse_input(raw)
        if kind != "id":
            raise ProviderError("Usa el enlace con el identificador (youtube.com/channel/UC…)")
        return Channel(external_id=value, name=value, url=f"https://www.youtube.com/channel/{value}")

    def search(self, query: str) -> list[Channel]:
        if not settings.youtube_api_key:
            raise ProviderError("La búsqueda de canales necesita YOUTUBE_API_KEY")
        data = self._api("search", part="snippet", type="channel", q=query, maxResults=8)
        return [Channel(external_id=i["id"]["channelId"], name=i["snippet"]["title"],
                        url=f"https://www.youtube.com/channel/{i['id']['channelId']}",
                        avatar_url=_thumb(i["snippet"].get("thumbnails", {})))
                for i in data.get("items", []) if i.get("id", {}).get("channelId")]

    def fetch(self, source) -> FetchResult:
        if not settings.youtube_api_key:
            return self._fetch_feed(source)
        try:
            return self._fetch_api(source)
        except ProviderError as api_error:
            if not api_error.retryable:
                raise
            try:
                return self._fetch_feed(source)
            except ProviderError:
                raise api_error  # el motivo original es más útil que el del respaldo

    def _fetch_api(self, source) -> FetchResult:
        # La lista de subidas de UCxxxx es UUxxxx; se prefiere la que devolvió la API.
        uploads = (source.extra or {}).get("uploads") or "UU" + source.external_id[2:]
        data = self._api("playlistItems", part="snippet,contentDetails", playlistId=uploads, maxResults=25)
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
                thumbnail_url=_thumb(snippet.get("thumbnails", {})),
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
                                  entry.published, entry.image))
        return FetchResult(items, "rss", channel_name=feed.title or None,
                           etag=res.headers.get("etag"), last_modified=res.headers.get("last-modified"))
