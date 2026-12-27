"""Lectura de RSS 2.0 y Atom, con caché condicional."""
import html
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit

import httpx
from defusedxml import DefusedXmlException
from defusedxml.ElementTree import ParseError, fromstring

from .. import net
from .base import FetchResult, Item, ProviderError

ATOM = "{http://www.w3.org/2005/Atom}"
MEDIA = "{http://search.yahoo.com/mrss/}"
ITUNES = "{http://www.itunes.com/dtds/podcast-1.0.dtd}"
CONTENT = "{http://purl.org/rss/1.0/modules/content/}"
TAG = re.compile(r"<[^>]*>")
IMG = re.compile(r"<img[^>]+src=[\"'](https://[^\"']+)", re.I)


@dataclass
class Entry:
    guid: str
    link: str
    title: str
    published: datetime | None
    image: str | None
    node: object

    @property
    def text(self) -> str:
        text = _text(self.node, f"{MEDIA}group/{MEDIA}description", f"{MEDIA}description", "description", f"{ATOM}summary")
        return " ".join(html.unescape(TAG.sub(" ", html.unescape(text[:12000]))).split())[:4000]

    @property
    def summary(self) -> str:
        return self.text[:300]


@dataclass
class Feed:
    title: str
    image: str | None
    entries: list[Entry]


def parse_date(text: str | None) -> datetime | None:
    if not text:
        return None
    text = text.strip()
    try:
        value = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        try:
            value = parsedate_to_datetime(text)
        except (ValueError, TypeError):
            return None
    return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)


def _text(node, *paths) -> str:
    for path in paths:
        found = node.findtext(path)
        if found and found.strip():
            return found.strip()
    return ""


def _image(node) -> str | None:
    for thumb in node.iter(f"{MEDIA}thumbnail"):
        if (thumb.get("url") or "").startswith("https://"):
            return thumb.get("url")
    for tag in (f"{MEDIA}content", "enclosure"):
        for el in node.iter(tag):
            is_image = (el.get("type") or "").startswith("image/") or el.get("medium") == "image"
            if is_image and (el.get("url") or "").startswith("https://"):
                return el.get("url")
    for el in node.iter(f"{ITUNES}image"):
        if (el.get("href") or "").startswith("https://"):
            return el.get("href")
    match = IMG.search(_text(node, f"{CONTENT}encoded", f"{ATOM}content") or _text(
        node, "description", f"{ATOM}summary"))
    return html.unescape(match.group(1)) if match else None


def _atom_link(node) -> str:
    links = node.findall(f"{ATOM}link")
    for link in links:
        if link.get("rel", "alternate") == "alternate":
            return link.get("href", "")
    return links[0].get("href", "") if links else ""


def parse(content: bytes) -> Feed:
    try:
        root = fromstring(content)
    except (ParseError, DefusedXmlException, ValueError):
        raise ProviderError("La respuesta no es un feed RSS válido", retryable=True)
    entries = []
    if root.tag == f"{ATOM}feed":
        for e in root.findall(f"{ATOM}entry"):
            link = _atom_link(e)
            entries.append(Entry(_text(e, f"{ATOM}id") or link, link, _text(e, f"{ATOM}title"),
                                 parse_date(_text(e, f"{ATOM}published", f"{ATOM}updated")), _image(e), e))
        logo = _text(root, f"{ATOM}logo", f"{ATOM}icon")
        return Feed(_text(root, f"{ATOM}title"), logo if logo.startswith("https://") else None, entries)
    channel = root.find("channel")
    if channel is None:
        raise ProviderError("La respuesta no es un feed RSS válido", retryable=True)
    for e in channel.findall("item"):
        link = _text(e, "link")
        entries.append(Entry(_text(e, "guid") or link, link, html.unescape(_text(e, "title")),
                             parse_date(_text(e, "pubDate")), _image(e), e))
    logo = _text(channel, "image/url")
    return Feed(_text(channel, "title"), logo if logo.startswith("https://") else None, entries)


def _retry_after(res: httpx.Response) -> int | None:
    value = res.headers.get("retry-after", "")
    return min(int(value), 86400) if value.isdigit() else None


def fetch_items(source, url: str, video_code: re.Pattern) -> FetchResult:
    """Publicaciones de un feed corriente. El código del enlace identifica la publicación aunque cambie el título."""
    res, feed = download(url, source.etag, source.last_modified)
    if feed is None:
        return FetchResult([], "feed", not_modified=True, etag=source.etag, last_modified=source.last_modified)
    items = []
    for entry in feed.entries:
        if not entry.link.startswith(("https://", "http://")):
            continue
        match = video_code.search(urlsplit(entry.link).path)
        text = entry.text
        title = entry.title or (text[:279] + "…" if len(text) > 280 else text) or "Sin título"
        items.append(Item(match.group(1) if match else entry.guid[:300], title, entry.link, entry.published, entry.image,
                          text=text if text != title else "", summary=text[:300]))
    return FetchResult(items, "feed", channel_name=feed.title or None, avatar_url=feed.image,
                       etag=res.headers.get("etag"), last_modified=res.headers.get("last-modified"))


def from_template(name: str, template: str, path: str) -> str:
    """Sin {path}, todos los canales leerían el mismo feed."""
    if "{path}" not in template or "://" not in template:
        raise ProviderError(f"{name} debe ser una dirección con {{path}}", retryable=True, retry_after=3600)
    return template.strip().replace("{path}", path)


def download(url: str, etag: str | None = None, last_modified: str | None = None):
    """Devuelve (respuesta, Feed | None). Feed es None cuando no hubo cambios (304)."""
    headers = {"Accept": "application/atom+xml, application/rss+xml, application/xml;q=0.9, */*;q=0.5"}
    if etag:
        headers["If-None-Match"] = etag
    if last_modified:
        headers["If-Modified-Since"] = last_modified
    try:
        res = net.get(url, headers=headers)
    except net.UnsafeURL as exc:
        raise ProviderError(str(exc))
    except httpx.HTTPError:
        raise ProviderError("No hay conexión con el servidor del feed", retryable=True)
    if res.status_code == 304:
        return res, None
    if res.status_code == 429:
        raise ProviderError("El servidor pide reducir la frecuencia (429)", retryable=True,
                            retry_after=_retry_after(res) or 3600)
    if res.status_code != 200 and urlsplit(url).hostname == "openrss.org":
        raise ProviderError(f"Open RSS no entregó el feed ({res.status_code}). Si el canal es nuevo para ellos, piden un "
                            "token gratuito. También puedes conectar el buzón de RADAR", retryable=True, retry_after=_retry_after(res))
    if res.status_code != 200:
        raise ProviderError(f"El servidor del feed respondió {res.status_code}", retryable=True,
                            retry_after=_retry_after(res))
    return res, parse(res.content)
