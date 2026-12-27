"""X: mediante la API oficial, que cobra por cada publicación leída, o un feed que indique el usuario.

Se pide únicamente lo posterior a la última publicación conocida (since_id) para no pagar dos veces.
"""
import re
from urllib.parse import urlsplit

import httpx

from .. import net
from ..config import settings
from ..core import AUTO, FEED, REMINDER
from . import feeds
from .base import Channel, FetchResult, Item, Provider, ProviderError
from .feeds import parse_date

NO_TOKEN = "X no permite leer perfiles sin su API de pago. Conecta el buzón para recibir los avisos de tu teléfono"
STATUS = re.compile(r"/status/(\d+)")
HANDLE = re.compile(r"[A-Za-z0-9_]{1,15}")
HOSTS = {"x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"}
RESERVED = {"home", "explore", "search", "i", "settings", "messages", "notifications", "hashtag", "intent"}


def parse_input(raw: str) -> str:
    raw = raw.strip()
    parts = urlsplit(raw if "://" in raw else f"https://{raw}")
    path = [p for p in parts.path.split("/") if p]
    if (parts.hostname or "").lower() not in HOSTS or not path or path[0].lower() in RESERVED \
            or not HANDLE.fullmatch(path[0]):
        raise ProviderError("Pega el enlace del perfil (x.com/nombre)")
    return path[0]


class X(Provider):
    key = "x"
    name = "X"
    min_interval = 15

    def mode(self, feed_url: str | None = None, verified: bool = False) -> str:
        if feed_url or settings.x_feed_template:
            return FEED
        return AUTO if settings.x_bearer_token else REMINDER

    @property
    def default_interval(self) -> int:
        return settings.x_interval

    def _api(self, path: str, **params) -> dict:
        try:
            res = net.get(f"{settings.x_api_base}/{path}", params=params,
                          headers={"Authorization": f"Bearer {settings.x_bearer_token}"})
        except httpx.HTTPError:
            raise ProviderError("No hay conexión con la API de X", retryable=True)
        if res.status_code == 200:
            try:
                return res.json()
            except ValueError:
                raise ProviderError("La API de X devolvió una respuesta ilegible", retryable=True)
        if res.status_code == 429:
            raise ProviderError("X pide reducir la frecuencia (429)", retryable=True, retry_after=900)
        if res.status_code == 402:
            raise ProviderError("Tu cuenta de la API de X no tiene saldo", retryable=True, retry_after=3600)
        if res.status_code in (401, 403):
            raise ProviderError("X rechazó el token; revisa X_BEARER_TOKEN", retryable=True, retry_after=3600)
        raise ProviderError(f"La API de X respondió {res.status_code}", retryable=True)

    def _user(self, handle: str) -> dict:
        user = self._api(f"users/by/username/{handle}", **{"user.fields": "profile_image_url"}).get("data")
        if not user:
            raise ProviderError("X no encuentra ese perfil")
        return user

    def offline(self, raw: str, feed_url: str | None = None) -> Channel:
        handle = parse_input(raw)
        return Channel(external_id=handle.lower(), name=f"@{handle}", url=f"https://x.com/{handle}", feed_url=feed_url)

    def resolve(self, raw: str, feed_url: str | None = None) -> Channel:
        channel = self.offline(raw, feed_url)
        if feed_url or settings.x_feed_template:
            return channel
        if not settings.x_bearer_token:
            return channel  # se seguirá con recordatorios
        user = self._user(channel.external_id)
        channel.name, channel.avatar_url = user.get("name") or channel.name, user.get("profile_image_url")
        channel.extra = {"user_id": user["id"]}
        return channel

    def fetch(self, source) -> FetchResult:
        feed = source.feed_url or settings.x_feed_template.replace("{path}", f"x/{source.external_id}")
        if feed:
            return feeds.fetch_items(source, feed, STATUS)
        if not settings.x_bearer_token:
            raise ProviderError(NO_TOKEN, retryable=True)
        extra, avatar = dict(source.extra or {}), None
        if not extra.get("user_id"):
            user = self._user(source.external_id)
            extra["user_id"], avatar = user["id"], user.get("profile_image_url")
        params = {"max_results": 10, "exclude": "replies,retweets", "tweet.fields": "created_at,attachments",
                  "expansions": "attachments.media_keys", "media.fields": "url,preview_image_url"}
        if extra.get("since_id"):
            params["since_id"] = extra["since_id"]
        data = self._api(f"users/{extra['user_id']}/tweets", **params)
        media = {m["media_key"]: m.get("url") or m.get("preview_image_url")
                 for m in data.get("includes", {}).get("media", [])}
        items = []
        for post in data.get("data", []):
            keys = post.get("attachments", {}).get("media_keys", [])
            items.append(Item(post["id"], " ".join(post["text"].split())[:300],
                              f"https://x.com/{source.external_id}/status/{post['id']}",
                              parse_date(post.get("created_at")), next((media[k] for k in keys if media.get(k)), None)))
        extra["since_id"] = data.get("meta", {}).get("newest_id") or extra.get("since_id")
        return FetchResult(items, "api", avatar_url=avatar, extra=extra)
