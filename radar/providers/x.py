"""X: mediante la API oficial, que cobra por cada publicación leída, o un feed que indique el usuario.

Se pide únicamente lo posterior a la última publicación conocida (since_id) para no pagar dos veces, y hay un tope
mensual propio (X_MONTHLY_POSTS) además del que se ponga en la consola de X.
"""
import html
import re
import threading
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

import httpx

from .. import net
from ..config import settings
from ..core import AUTO, FEED, REMINDER
from . import feeds
from .base import Channel, FetchResult, Item, Provider, ProviderError
from .feeds import parse_date

NO_TOKEN = "X no permite leer perfiles sin su API de pago. Falta X_BEARER_TOKEN o un feed para este perfil"
FIRST, PAGE, PAGES = 10, 100, 3  # la primera lectura es corta porque cada publicación se paga
POST_PRICE, USER_PRICE = 0.005, 0.010  # dólares, docs.x.com, diciembre de 2026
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


def usd(posts: int, users: int = 0) -> float:
    return round(posts * POST_PRICE + users * USER_PRICE, 3)


def _next_month(now: datetime) -> int:
    """Segundos hasta el día 1, cuando el tope vuelve a cero."""
    first = (now.replace(day=1) + timedelta(days=32)).replace(day=1, hour=0, minute=5, second=0)
    return int((first - now).total_seconds())


def _text(post: dict) -> str:
    """Texto completo, con los enlaces acortados (t.co) sustituidos por su dirección real y sin el de la imagen adjunta."""
    note = post.get("note_tweet") or post.get("note_post") or {}
    text, entities = note.get("text") or post["text"], (note if note.get("text") else post).get("entities") or {}
    for link in entities.get("urls", []):
        real = link.get("expanded_url") or ""
        own = "/photo/" in real or "/video/" in real or link.get("media_key")
        text = text.replace(link.get("url", ""), "" if own else real) if link.get("url") else text
    return html.unescape(text).strip()


class X(Provider):
    key = "x"
    name = "X"
    min_interval = 15

    def __init__(self):
        self._lock, self._posts, self._users = threading.Lock(), 0, 0
        self.month_posts = 0  # leídas este mes antes de este proceso

    def drain_usage(self) -> tuple[int, int]:
        """Publicaciones y perfiles leídos (cobrados) desde la última llamada."""
        with self._lock:
            used, self._posts, self._users = (self._posts, self._users), 0, 0
        return used

    def _left(self) -> int:
        return settings.x_monthly_posts - self.month_posts - self._posts

    def mode(self, feed_url: str | None = None, verified: bool = False) -> str:
        if feed_url or settings.x_feed_template:
            return FEED
        return AUTO if settings.x_bearer_token else REMINDER

    @property
    def default_interval(self) -> int:
        return settings.x_interval

    def _api(self, path: str, **params) -> dict:
        if not re.fullmatch(r"[\w%.~+/=-]{8,}", settings.x_bearer_token):
            raise ProviderError("X_BEARER_TOKEN no tiene el formato de un token", retryable=True, retry_after=3600)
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
            wait = res.headers.get("retry-after", "")
            raise ProviderError("X pide reducir la frecuencia (429)", retryable=True,
                                retry_after=min(int(wait), 86400) if wait.isdigit() else 900)
        if res.status_code == 402:
            raise ProviderError("Tu cuenta de la API de X no tiene saldo", retryable=True, retry_after=3600)
        if res.status_code in (401, 403):
            raise ProviderError("X rechazó el token; revisa X_BEARER_TOKEN", retryable=True, retry_after=3600)
        raise ProviderError(f"La API de X respondió {res.status_code}", retryable=True)

    def _user(self, handle: str) -> dict:
        user = self._api(f"users/by/username/{handle}", **{"user.fields": "profile_image_url,description"}).get("data")
        if not user:
            raise ProviderError("X no encuentra ese perfil")
        with self._lock:
            self._users += 1
        return user

    @staticmethod
    def _profile(user: dict) -> dict:
        return {"user_id": user["id"], "about": user.get("description", "")[:1500]}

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
        channel.extra = self._profile(user)
        return channel

    def fetch(self, source) -> FetchResult:
        feed = source.feed_url or (settings.x_feed_template and feeds.from_template(
            "X_FEED_TEMPLATE", settings.x_feed_template, f"x/{source.external_id}"))
        if feed:
            return feeds.fetch_items(source, feed, STATUS)
        if not settings.x_bearer_token:
            raise ProviderError(NO_TOKEN, retryable=True)
        extra, avatar, name = dict(source.extra or {}), None, None
        if not extra.get("user_id"):
            user = self._user(source.external_id)
            extra |= self._profile(user)
            avatar, name = user.get("profile_image_url"), user.get("name")
        try:
            items = self._posts_since(source.external_id, extra)
        except ProviderError as exc:
            exc.extra = extra  # el perfil ya se pagó: no se vuelve a pedir
            raise
        return FetchResult(items, "api", channel_name=name, avatar_url=avatar, extra=extra)

    def _posts_since(self, handle: str, extra: dict) -> list[Item]:
        params = {"exclude": "replies,retweets", "tweet.fields": "created_at,attachments,entities,note_tweet",
                  "expansions": "attachments.media_keys", "media.fields": "type,url,preview_image_url"}
        since, items, newest = extra.get("since_id"), [], None
        if since:
            params["since_id"] = since
        for _ in range(PAGES if since else 1):
            left = self._left()
            if left < 5:  # el mínimo que admite X por consulta
                if items:
                    break
                raise ProviderError(f"Se alcanzó el tope de {settings.x_monthly_posts} publicaciones de X al mes "
                                    "(X_MONTHLY_POSTS). Vuelve a leerse el día 1", retryable=True,
                                    retry_after=_next_month(datetime.now(timezone.utc)))
            data = self._api(f"users/{extra['user_id']}/tweets", max_results=min(PAGE if since else FIRST, left), **params)
            posts, meta = data.get("data", []), data.get("meta", {})
            if data.get("errors") and not posts and not meta:
                raise ProviderError("X no permite leer ese perfil: puede ser privado o estar suspendido")
            with self._lock:
                self._posts += len(posts)
            media = {m["media_key"]: m for m in data.get("includes", {}).get("media", [])}
            items += [self._item(handle, post, media) for post in posts]
            newest = newest or meta.get("newest_id")
            if not meta.get("next_token") or not posts:
                break
            params["pagination_token"] = meta["next_token"]
        extra["since_id"] = newest or since
        return items

    @staticmethod
    def _item(handle: str, post: dict, media: dict) -> Item:
        attached = [media[k] for k in post.get("attachments", {}).get("media_keys", []) if k in media]
        text = _text(post)
        video = any(m.get("type") in ("video", "animated_gif") for m in attached)
        short = " ".join(text.split())
        title = short if len(short) <= 280 else short[:279].rsplit(" ", 1)[0] + "…"
        return Item(post["id"], title or ("Video" if video else "Imagen" if attached else "Publicación"),
                    f"https://x.com/{handle}/status/{post['id']}", parse_date(post.get("created_at")),
                    next((u for m in attached if (u := m.get("url") or m.get("preview_image_url"))), None),
                    text=text[:4000] if len(short) > 280 else "", media="video" if video else "image" if attached else None,
                    summary=short[:300])
