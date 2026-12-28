"""Reglas comunes a las dos modalidades de RADAR (servidor y GitHub Pages).

Aquí no hay red, base de datos ni archivos: solo decisiones. monitor.py y site.py guardan el resultado.
"""
import re
import unicodedata
from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

# Modalidad de seguimiento de una fuente.
AUTO, FEED, REMINDER = "auto", "feed", "reminder"
# Clase de entrada en el centro de notificaciones. Un recordatorio nunca es una publicación.
POST, REVIEW, RELEASE = "post", "reminder", "release"

REVIEW_HOUR = 18
GROUP_FROM = 4  # a partir de cuántos avisos pendientes se envía un resumen


@dataclass
class Found:
    item: object
    published: datetime | None
    is_new: bool


def select_new(items, known, *, oldest: datetime | None, now: datetime, baseline_done: bool,
               since: datetime | None) -> list[Found]:
    """Publicaciones que no se conocían, indicando cuáles son novedad.

    - Primera lectura o tras una pausa: solo es novedad lo publicado desde `since`.
    - Después: todo lo desconocido, salvo que sea más antiguo que cuanto hay registrado. Si un canal borra
      videos, los más viejos vuelven a asomar al final de la lista.
    """
    found, seen = [], set()
    for item in items:
        if item.external_id in known or item.external_id in seen:
            continue
        seen.add(item.external_id)
        published = min(item.published_at, now) if item.published_at else None
        if baseline_done:
            is_new = not (published and oldest and published < oldest)
        else:
            is_new = bool(since and published and published >= since)
        found.append(Found(item, published, is_new))
    return found


def may_have_gap(items, found: list[Found], known) -> bool:
    """Si nada de lo leído se conocía, pudo publicarse más de lo que cabe en la lista."""
    return bool(known) and len(items) >= 10 and len(found) == len(items)


LINKS = re.compile(r"https?://\S+|www\.\S+|<[^>]+>")


def sample(items) -> str:
    """Resumen de las descripciones recientes, para reconocer el tema del canal.

    Las frases que se repiten de un video a otro (redes, patrocinios) cuentan una sola vez.
    """
    phrases: dict[str, None] = {}
    for item in items[:15]:
        for phrase in re.split(r"[\n.!?]+", LINKS.sub(" ", item.summary or "")):
            if len(phrase := " ".join(phrase.split())) > 12:
                phrases[phrase[:160]] = None
    return ". ".join(phrases)[:1200]


# --- Recordatorios ---

def next_reminder(after: datetime, zone: ZoneInfo, every_days: int) -> datetime:
    """Próximo recordatorio: `every_days` días después, a las 18:00 de la zona del usuario."""
    day = after.astimezone(zone).date() + timedelta(days=every_days)
    return datetime.combine(day, time(REVIEW_HOUR), zone)


def reminder_due(last: date | None, now: datetime, zone: ZoneInfo, every_days: int) -> bool:
    if not every_days:
        return False
    return last is None or now >= datetime.combine(last + timedelta(days=every_days), time(REVIEW_HOUR), zone)


def reminder_text(name: str, platform: str) -> str:
    return f"Toca revisar {name} en {platform}"


# --- La misma persona en varias plataformas ---

def _key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", name.lower())) or name


def leaders(target: dict, sources: list[dict]) -> list[dict]:
    """Canales de YouTube de la misma persona que `target`, una fuente de Rumble o X.

    Lo son los que se llaman igual y los que enlazan en su descripción alguna cuenta con ese nombre.
    Cada fuente es un dict con platform, name, url, handle y about.
    """
    name = _key(target["name"])
    same = [s for s in sources if _key(s["name"]) == name]
    links = {re.sub(r"^https?://(www\.)?", "", s["url"]).lower().rstrip("/") for s in [target, *same]}
    links |= {f"youtube.com/{s['handle']}".lower() for s in same if s.get("handle")}
    mention = re.compile("(?:" + "|".join(map(re.escape, sorted(links))) + r")(?![\w.-]*\w)", re.I)
    return [s for s in sources if s["platform"] == "youtube" and (s in same or mention.search(s.get("about") or ""))]


def follow_text(leader: str, platform: str, title: str) -> tuple[str, str]:
    """Título y explicación del aviso: lo de YouTube es seguro; lo de la otra plataforma, solo probable."""
    return (f"{leader} publicó en YouTube. Revisa {platform}",
            f"«{title[:150]}». Puede haber algo también en {platform}; ábrelo para comprobarlo.")


# --- Avisos ---

def quiet_until(now: datetime, zone: ZoneInfo, start: str | None, end: str | None) -> datetime | None:
    """Fin del horario silencioso si `now` cae dentro; None si se puede avisar. Admite cruzar la medianoche."""
    if not start or not end or start == end:
        return None
    local = now.astimezone(zone)
    begin, finish = time.fromisoformat(start), time.fromisoformat(end)
    clock = local.time().replace(tzinfo=None)
    inside = begin <= clock < finish if begin < finish else clock >= begin or clock < finish
    if not inside:
        return None
    day = local.date() + timedelta(days=1 if begin > finish and clock >= begin else 0)
    return datetime.combine(day, finish, zone)


def payload(kind: str, *, platform: str, source: str, title: str, url: str, tag: str, id=None,
            icon: str | None = None, image: str | None = None, text: str | None = None) -> dict:
    """Contenido de un aviso. Siempre dice de qué plataforma y canal viene."""
    if kind == REVIEW:
        head, body = title, text or f"{platform} no comunica si hay algo nuevo. Ábrelo para comprobarlo."
    elif kind == RELEASE:
        head, body = f"Ya disponible: {source}", title[:300]
    else:
        head, body = f"{source} publicó en {platform}", title[:300]
    return {"title": head, "body": body, "url": url, "tag": tag, "id": id, "icon": icon, "image": image,
            "kind": kind, "platform": platform, "source": source}


def group(payloads: list[dict]) -> dict:
    """Resume varios avisos en uno, sin mezclar recordatorios con publicaciones."""
    posts = [p for p in payloads if p.get("kind") != REVIEW]
    by_source = Counter((p.get("source") or "RADAR", p.get("platform") or "") for p in posts)
    reviews = len(payloads) - len(posts)
    if len(by_source) == 1 and not reviews:
        (source, platform), n = next(iter(by_source.items()))
        title, lines = f"{source}: {n} publicaciones nuevas en {platform}", [p["body"] for p in posts[:4]]
    else:
        title = f"{len(posts)} publicaciones nuevas" if posts else f"{reviews} canales por revisar"
        lines = [f"{source} ({platform}): {n}" for (source, platform), n in by_source.most_common(5)]
        if posts and reviews:
            lines.append(f"Por revisar: {reviews}")
        elif reviews:
            lines = [f"{p['source']} ({p['platform']})" for p in payloads[:5]]
    return {"title": title, "body": "\n".join(lines), "url": "./#/notificaciones", "tag": "resumen", "id": None,
            "kind": "group", "count": len(payloads)}
