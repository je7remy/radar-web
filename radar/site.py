"""Versión para GitHub Pages: sin servidor ni base de datos.

python -m radar.site build WEB [NUEVAS]    lee fuentes.txt y actualiza WEB/data.json
    RADAR_FEEDS        secreto: "CANAL FEED" por línea, para Rumble y X
    RADAR_PUBLISHED    copia de la última data.json publicada, con las horas de cada lectura
    RADAR_TEST=true    con notify, añade un aviso de prueba
    RADAR_FORCE=1      lee todo ahora, sin esperar el turno de cada plataforma
python -m radar.site apply PETICIONES CARPETA [WEB]   atiende las peticiones hechas con el botón
python -m radar.site notify NUEVAS         envía los avisos con el secreto RADAR_PUSH
python -m radar.site export DESTINO REPO   prepara el repositorio público
"""
import json
import os
import re
import shutil
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from zoneinfo import ZoneInfo

from . import core, net
from .config import ROOT, settings
from .listing import FILE, format_line, private_feeds, read_list
from .providers import PROVIDERS, ProviderError, detect
from .providers.x import usd

KEEP, KEEP_ALL = 100, 4000  # publicaciones por canal y en total: la página se descarga entera en el teléfono
TEXT = 2000  # caracteres del texto completo que viajan a la página
RETRY_SECONDS = 5
MAX_LINES = 200  # cambios por petición
EVERY = {"rumble": timedelta(minutes=50), "x": timedelta(minutes=50)}  # una de cada dos ejecuciones; YouTube, en todas
TIMES = ("last_check_at", "last_success_at", "retry_at", "failures", "etag", "last_modified")
DETAIL = ("handle", "about", "topics")  # datos del canal que ayudan a reconocer su tema
ZONE = ZoneInfo(os.environ.get("RADAR_TZ") or "America/Santo_Domingo")


def _kind(entry: dict) -> str:
    return entry.get("kind") or (core.REVIEW if entry.get("reminder") else core.POST)


def build(web: Path, listing: Path = FILE) -> list[dict]:
    """Actualiza data.json conservando lo anterior si una fuente falla. Devuelve los avisos por enviar."""
    target = web / "data.json"
    data = json.loads(target.read_text(encoding="utf-8")) if target.is_file() else {"next_id": 1, "sources": []}
    previous = {(s["platform"], s["external_id"]): s for s in data["sources"]}
    now = datetime.now(timezone.utc)
    stamp = now.isoformat(timespec="seconds")
    force = os.environ.get("RADAR_FORCE") == "1"
    _carry(previous, data.get("generated_at", ""))
    sources, news, first_id = [], [], data["next_id"]  # desde este id, detectado en esta lectura
    channels, problems = read_list(listing)
    problems += [f"RADAR_FEEDS, {p}" for p in private_feeds(channels, os.environ.get("RADAR_FEEDS", ""))]
    month, spent = f"{now:%Y-%m}", data.get("usage", {}).get("x", {})
    spent = spent if spent.get("month") == month else {"month": month, "posts": 0, "users": 0}
    PROVIDERS["x"].drain_usage()
    PROVIDERS["x"].month_posts = spent["posts"]
    keep = max(30, min(KEEP, KEEP_ALL // max(len(channels), 1)))
    details = data.pop("details", {})
    details |= _refresh(channels, previous, now, details)

    def add(source: dict, provider, kind: str, external_id: str, title: str, url: str, published: str, *,
            image: str | None = None, text: str = "", media: str | None = None, history: bool = False) -> None:
        entry = {"id": data["next_id"], "external_id": external_id, "kind": kind, "title": title, "url": url,
                 "thumbnail": image, "published_at": published, "detected_at": stamp}
        data["next_id"] += 1
        entry |= {k: v for k, v in (("text", text), ("media", media)) if v}
        if history:
            entry["history"] = True  # ya estaba al agregar el canal: cuenta como completado
        else:
            key = f"{provider.key}:{external_id}"
            news.append(core.payload(kind, platform=provider.name, source=source["name"], title=title, url=url,
                                     tag=key, id=key, icon=source["avatar"], image=image, text=text))
        source["items"].append(entry)

    # YouTube va primero: lo que publique decide los recordatorios de Rumble y X de la misma persona.
    order = [(p.key, c.external_id) for p, c in channels]
    for provider, channel in sorted(channels, key=lambda pc: pc[0].key != "youtube"):
        source = previous.get((provider.key, channel.external_id))
        if not source:
            source = {"id": data["next_id"], "platform": provider.key, "external_id": channel.external_id,
                      "avatar": None, "last_success_at": None, "added_at": stamp, "items": []}
            data["next_id"] += 1
        detail = details.get(f"{provider.key}:{channel.external_id}", {})
        source.update({k: v for k, v in detail.items() if v})
        if handle := channel.extra.get("handle"):
            source["handle"] = handle
        source["category"] = channel.extra.get("category")
        source["avatar"] = channel.avatar_url or source["avatar"]
        # Sin nombre en la lista vale el que ya se hubiera leído del canal.
        name = channel.name if channel.name != channel.external_id else source.get("name") or channel.name
        source.update(name=name, url=channel.url, error=None, review_days=channel.review_days)
        sources.append(source)
        last = max((i["published_at"] for i in source["items"] if _kind(i) == core.REVIEW), default=None)
        last_day = datetime.fromisoformat(last).astimezone(ZONE).date() if last else None
        others = [s for k, s in previous.items() if k in order and s not in sources]
        guides = [] if provider.key == "youtube" else core.leaders(source, [*sources, *others])
        fresh = max(((i["published_at"], g["name"], i) for g in guides for i in g["items"]
                     if i["id"] >= first_id and not i.get("history")), key=lambda x: x[0], default=None)
        due = bool(fresh and channel.review_days) if guides else core.reminder_due(last_day, now, ZONE, channel.review_days)

        def mode() -> str:
            return provider.mode(channel.feed_url, source.get("feed_verified", False))

        # Sin feed conocido solo se prueba una vez, junto con el recordatorio.
        if (due or source.get("mode") is None) if mode() == core.REMINDER else force or _turn(source, provider, now):
            _read(source, provider, channel, now, stamp, add, quiet=mode() == core.REMINDER)
        source["mode"] = mode()
        source.pop("follows", None)
        if guides and source["mode"] == core.REMINDER:
            source["follows"] = [g["name"] for g in guides]
        if source["mode"] != core.REMINDER:
            source["items"] = [i for i in source["items"] if _kind(i) != core.REVIEW]
        elif due or not channel.review_days:
            source["items"] = [i for i in source["items"] if _kind(i) != core.REVIEW]
            if fresh and due:
                _, leader, post = fresh
                title, text = core.follow_text(leader, provider.name, post["title"])
                add(source, provider, core.REVIEW, f"revisar:{post['external_id']}", title, channel.url, stamp, text=text)
            elif due:
                local = now.astimezone(ZONE).date()
                add(source, provider, core.REVIEW, f"revisar:{local}", core.reminder_text(name, provider.name),
                    channel.url, stamp)
        source["items"] = sorted(source["items"], key=lambda i: i["published_at"], reverse=True)[:keep]
        pause = "" if source.get("last_check_at") == stamp or source["mode"] == core.REMINDER else ", no tocaba leerla"
        print(f"{source['name']} ({provider.name}, {source['mode']}{pause}): {source['error'] or 'bien'}")
    sources.sort(key=lambda s: order.index((s["platform"], s["external_id"])))
    for problem in problems:
        print(f"Omitida {problem}")
    if set(previous) != {(s["platform"], s["external_id"]) for s in sources}:
        data["changed_at"] = stamp
    posts, users = PROVIDERS["x"].drain_usage()
    if posts or users or spent["posts"]:
        spent = {"month": month, "posts": spent["posts"] + posts, "users": spent["users"] + users}
        spent |= {"limit": settings.x_monthly_posts, "usd": usd(spent["posts"], spent["users"])}
        data["usage"] = {"x": spent}
        print(f"X: {posts} publicaciones cobradas ahora; {spent['posts']} de {spent['limit']} este mes (unos ${spent['usd']})")
    else:
        data.pop("usage", None)
    data.update(sources=sources, generated_at=stamp)
    _save(target, data)
    return news


def _configuration() -> None:
    """Qué conexiones hay, sin mostrar ninguna: queda en el registro público de la ejecución."""
    state = {"X_BEARER_TOKEN": settings.x_bearer_token, "X_FEED_TEMPLATE": settings.x_feed_template,
             "RUMBLE_FEED_TEMPLATE": os.environ.get("RUMBLE_FEED_TEMPLATE"), "RADAR_FEEDS": os.environ.get("RADAR_FEEDS"),
             "YOUTUBE_API_KEY": settings.youtube_api_key}
    print("Conexiones: " + ", ".join(f"{name} {'sí' if value else 'no'}" for name, value in state.items()))


def _carry(previous: dict, generated: str) -> None:
    """Las horas de lectura no se guardan en Git (sería un cambio cada media hora): se toman de la página publicada."""
    try:
        live = json.loads(Path(os.environ.get("RADAR_PUBLISHED") or "/nada").read_text(encoding="utf-8"))
        if live["generated_at"] < generated:
            return
        for s in live["sources"]:
            if own := previous.get((s["platform"], s["external_id"])):
                own.update({k: s[k] for k in TIMES if s.get(k) is not None})
    except (OSError, ValueError, KeyError, TypeError):
        return  # sin esa copia solo se lee alguna vez de más


def _turn(source: dict, provider, now: datetime) -> bool:
    """X y Rumble se leen cada hora como mucho, y tras un fallo se espera lo que corresponda."""
    if provider.key not in EVERY:
        return True
    if source.get("mode") == core.REMINDER:  # se acaba de conectar
        return True
    if source.get("retry_at"):
        return now >= datetime.fromisoformat(source["retry_at"])
    last = source.get("last_check_at")
    return not last or now - datetime.fromisoformat(last) >= EVERY[provider.key]


def _fetch(provider, request):
    """Un segundo intento para los tropiezos de red. Un error inesperado no detiene a las demás fuentes."""
    for attempt in (1, 2):
        try:
            return provider.fetch(request)
        except ProviderError as exc:
            if attempt == 2 or provider.key not in EVERY or not exc.retryable or exc.retry_after:
                raise
            request.extra = exc.extra or request.extra
            time.sleep(RETRY_SECONDS)
        except Exception as exc:  # solo el tipo: el mensaje podría llevar la dirección privada de un feed
            print(f"Error inesperado ({type(exc).__name__})")
            raise ProviderError("Error interno al leer esta fuente", retryable=True)


def _save(target: Path, data: dict) -> None:
    """Una publicación por línea: archivo compacto y con diferencias legibles en el historial de Git."""
    items = {}

    def hold(item: dict) -> str:
        key = f"@@{len(items)}@@"
        items[f'"{key}"'] = json.dumps(item, ensure_ascii=False, separators=(",", ":"))
        return key

    light = {**data, "sources": [{**s, "items": [hold(i) for i in s["items"]]} for s in data["sources"]]}
    text = re.sub(r'"@@\d+@@"', lambda m: items[m.group()], json.dumps(light, ensure_ascii=False, indent=0))
    target.write_text(text, encoding="utf-8")


def _refresh(channels: list, previous: dict, now: datetime, done: dict) -> dict[str, dict]:
    """Descripción, @usuario y avatar. Con la API, cada semana; sin ella, una sola vez por canal al agregarlo."""
    youtube, stamp = PROVIDERS["youtube"], now.isoformat(timespec="seconds")

    def detail(c) -> dict:
        return {**{k: c.extra.get(k) for k in DETAIL}, "avatar": c.avatar_url, "name": c.name, "detail_at": stamp}

    if not settings.youtube_api_key:
        found = {}
        for provider, c in channels:
            key = f"youtube:{c.external_id}"
            if provider is youtube and key not in done and not previous.get((provider.key, c.external_id), {}).get("detail_at"):
                if len(found) == 10:  # el resto, en la próxima lectura
                    break
                found[key] = detail(youtube.resolve(c.external_id))
        return found
    week = (now - timedelta(days=7)).isoformat()
    due = [c.external_id for p, c in channels if p is youtube
           and previous.get((p.key, c.external_id), {}).get("detail_at", "") < week]
    try:
        found = youtube.refresh(due) if due else {}
    except ProviderError as exc:
        print(f"Datos de los canales: {exc}")
        return {}
    return {f"youtube:{i}": detail(c) for i, c in found.items()}


def _read(source: dict, provider, channel, now: datetime, stamp: str, add, *, quiet: bool) -> None:
    """Lee una fuente. `quiet`: es solo una prueba, y que falle no es un error."""
    source["last_check_at"] = stamp
    try:
        result = _fetch(provider, SimpleNamespace(
            external_id=channel.external_id, url=channel.url, feed_url=channel.feed_url, avatar_url=source["avatar"],
            extra=source.get("extra") or {}, etag=source.get("etag"), last_modified=source.get("last_modified")))
    except ProviderError as exc:
        source["error"] = None if quiet else str(exc)
        if exc.extra:
            source["extra"] = exc.extra
        if not quiet and provider.key in EVERY:
            source["failures"] = source.get("failures", 0) + 1
            wait = exc.retry_after or min(3600 * 2 ** (source["failures"] - 1), 12 * 3600)
            source["retry_at"] = (now + timedelta(seconds=wait)).isoformat(timespec="seconds")
        return
    for key in ("failures", "retry_at", "etag", "last_modified"):
        source.pop(key, None)
    if provider.key in EVERY:
        source.update({k: v for k, v in (("etag", result.etag), ("last_modified", result.last_modified)) if v})
    first_read, source["last_success_at"] = source["last_success_at"] is None, stamp
    source["feed_verified"] = source.get("feed_verified", False) or result.method == "feed"
    if result.extra:
        source["extra"] = {k: v for k, v in result.extra.items() if k != "about"}
        if about := result.extra.get("about"):
            source["about"] = about
    source["avatar"] = source["avatar"] or result.avatar_url
    if source["name"] == channel.external_id and result.channel_name:
        source["name"] = result.channel_name[:200]
    if text := core.sample(result.items):
        source["sample"] = text
    known = {i["external_id"]: i for i in source["items"] if _kind(i) == core.POST}
    for item in result.items:
        if old := known.get(item.external_id):
            old.update(title=item.title or old["title"], thumbnail=item.thumbnail_url or old["thumbnail"])
            old.update({k: v for k, v in (("text", item.text[:TEXT]), ("media", item.media)) if v})
    oldest = min((datetime.fromisoformat(i["published_at"]) for i in known.values()), default=None)
    for f in core.select_new(result.items, known, oldest=oldest, now=now, baseline_done=not first_read, since=None):
        add(source, provider, core.POST, f.item.external_id, f.item.title, f.item.url,
            (f.published or now).isoformat(timespec="seconds"), image=f.item.thumbnail_url,
            text=f.item.text[:TEXT], media=f.item.media, history=not f.is_new)


def apply(requests: list[dict], listing: Path = FILE, web: Path | None = None) -> dict[int, str]:
    """Aplica a fuentes.txt las peticiones creadas por el botón. Devuelve la respuesta para cada una.

    Cada línea del cuerpo es "agregar ENLACE [FEED]", "quitar ENLACE" o "revisar ENLACE DÍAS". Cualquier otra cosa se ignora.
    Con `web`, el resultado también se anota en data.json para que la página pueda mostrarlo.
    """
    answers, reports, details = {}, [], {}
    for request in requests:
        if not request["title"].startswith("RADAR:"):
            continue
        results = []
        for raw in request["body"].splitlines()[:MAX_LINES]:
            verb, *args = raw.split()[:3] or [""]
            if verb not in ("agregar", "quitar", "revisar") or not args:
                continue
            try:
                action = {"agregar": _add, "quitar": _remove, "revisar": _review}[verb]
                status, text = action(listing, *args, **({"details": details} if verb == "agregar" else {}))
            except ProviderError as exc:
                status, text = "failed", f"No se pudo {verb} `{args[0][:200].replace('`', '')}`: {exc}"
            results.append({"status": status, "text": text, "link": args[0][:200]})
        answers[request["number"]] = "\n".join(f"- {x['text']}" for x in results) or "No encontré ningún canal en la petición."
        reports.append({"number": request["number"], "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                        "results": [{**x, "text": x["text"].replace("`", "")} for x in results]})
    target = web and web / "data.json"
    if target and reports and target.is_file():
        data = json.loads(target.read_text(encoding="utf-8"))
        data["requests"] = [*reports, *data.get("requests", [])][:5]
        data["changed_at"] = reports[0]["at"]
        data["details"] = details
        _save(target, data)
    return answers


def _add(listing: Path, url: str, feed: str | None = None, *, details: dict) -> tuple[str, str]:
    provider = detect(url)
    if feed:
        try:
            net.check_url(feed)
        except (net.UnsafeURL, net.httpx.HTTPError) as exc:
            raise ProviderError(f"el feed no es válido ({exc})")
    known = {(p.key, c.external_id): c for p, c in read_list(listing)[0]}
    # Lo que ya está en la lista no gasta ninguna consulta.
    channel = next((c for (key, _), c in known.items() if key == provider.key == "youtube"
                    and (c.extra.get("handle") or "").lower() == url.strip("/").rsplit("/", 1)[-1].lower()), None)
    if not channel:
        try:
            channel = provider.resolve(url, feed) if provider.key == "youtube" else provider.offline(url, feed)
        except ProviderError:
            if provider.key == "youtube" or not feed:
                raise
            channel = provider.offline(url)
    if (provider.key, channel.external_id) in known:
        if not feed:
            return "already", f"{known[provider.key, channel.external_id].name} ya estaba en la lista."
        _remove(listing, url if provider.key != "youtube" else channel.url)
    details[f"{provider.key}:{channel.external_id}"] = {
        **{k: channel.extra.get(k) for k in DETAIL}, "detail_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    text = listing.read_text(encoding="utf-8").rstrip("\n") if listing.is_file() else ""
    listing.write_text(f"{text}\n{format_line(channel)}\n".lstrip("\n"), encoding="utf-8")
    return "added", f"{channel.name} ({provider.name}) agregado."


def _review(listing: Path, url: str, days: str = "") -> tuple[str, str]:
    provider = detect(url)
    target = provider.offline(url).external_id
    found = next((c for p, c in read_list(listing)[0] if (p.key, c.external_id) == (provider.key, target)), None)
    if not found or not days.isdigit():
        return "failed", "No encontré ese canal o la frecuencia no es válida."
    found.review_days = min(int(days), 30)
    _remove(listing, url)
    with listing.open("a", encoding="utf-8") as file:
        file.write(format_line(found) + "\n")
    return "changed", f"{found.name}: " + ("sin recordatorios." if not found.review_days else "recordatorio diario." if found.review_days == 1
                               else f"recordatorio cada {found.review_days} días.")


def _remove(listing: Path, url: str, *_: str) -> tuple[str, str]:
    provider = detect(url)
    target = provider.offline(url).external_id
    kept, removed = [], False
    for line in listing.read_text(encoding="utf-8").splitlines():
        text = line.strip()
        if text and not text.startswith("#"):
            other = detect(text.split()[0])
            try:
                if other.key == provider.key and other.offline(text.split()[0]).external_id == target:
                    removed = True
                    continue
            except ProviderError:
                pass
        kept.append(line)
    if not removed:
        return "failed", "Ese canal no estaba en la lista."
    listing.write_text("\n".join(kept) + "\n", encoding="utf-8")
    return "removed", "Canal quitado."


def notify(news: list[dict]) -> None:
    """RADAR_PUSH lleva una línea JSON por dispositivo. Nunca se imprime su contenido."""
    lines = [line for line in os.environ.get("RADAR_PUSH", "").splitlines() if line.strip()]
    if os.environ.get("RADAR_TEST") == "true":
        news = [*news, {"title": "RADAR está conectado", "body": "Los avisos llegarán a este dispositivo.", "url": "./#/notificaciones",
                        "tag": "prueba", "id": None, "icon": None, "image": None, "kind": "test"}]
    if not news or not lines:
        print(f"{len(news)} novedades, {len(lines)} dispositivos: nada que enviar")
        return
    from pywebpush import webpush

    for number, line in enumerate(lines, 1):
        try:
            device = json.loads(line)
            if not net.valid_endpoint(device["endpoint"]):
                raise ValueError("servicio push desconocido")
            payloads = news if len(news) < core.GROUP_FROM else [core.group(news)]
            for payload in payloads:
                _send(webpush, device, payload)
            print(f"Dispositivo {number}: {len(news)} novedades en {len(payloads)} avisos")
        except Exception as exc:  # el mensaje podría contener la dirección del dispositivo
            status = getattr(getattr(exc, "response", None), "status_code", None)
            print(f"Dispositivo {number}: no se pudo enviar ({status or type(exc).__name__})")


def _send(webpush, device: dict, payload: dict) -> None:
    """Tres intentos: aquí no hay una cola que lo repita más tarde."""
    for attempt in range(3):
        try:
            webpush({"endpoint": device["endpoint"], "keys": device["keys"]},
                    data=json.dumps(payload, ensure_ascii=False).encode(), vapid_private_key=device["vapid"],
                    vapid_claims={"sub": "https://github.com"}, ttl=86400, headers={"Urgency": "high"}, timeout=15)
            return
        except Exception as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if attempt == 2 or status in (400, 401, 403, 404, 410, 413):
                raise
            time.sleep(5 * (attempt + 1))


def export(target: Path, repo: str) -> None:
    code = ["__init__.py", "config.py", "core.py", "net.py", "listing.py", "site.py", "providers"]
    for name in ["radar", "web/js", "web/fonts", "web/icons", ".github"]:
        shutil.rmtree(target / name, ignore_errors=True)
    (target / "radar").mkdir(parents=True)
    ignore = shutil.ignore_patterns("__pycache__")
    for name in code:
        origin = ROOT / "radar" / name
        (shutil.copytree if origin.is_dir() else shutil.copy)(origin, target / "radar" / name,
                                                              **({"ignore": ignore} if origin.is_dir() else {}))
    shutil.copytree(ROOT / "web", target / "web", dirs_exist_ok=True)
    shutil.copytree(ROOT / "site", target, dirs_exist_ok=True)
    if not (target / "fuentes.txt").exists():
        shutil.copy(FILE, target)
    index = target / "web/index.html"
    policy = ("default-src 'none'; script-src 'self' https://www.youtube.com/iframe_api https://www.youtube.com/s/player/; "
              "frame-src https://www.youtube-nocookie.com; style-src 'self'; font-src 'self'; connect-src 'self' https://workqjfdvosxqljqhzzd.supabase.co; "
              "img-src 'self' https: data:; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'")
    text = index.read_text(encoding="utf-8").replace('<html lang="es">', f'<html lang="es" data-repo="{repo}">')
    index.write_text(re.sub(r'(<meta charset="utf-8">)', rf'\1\n<meta http-equiv="Content-Security-Policy" content="{policy}">',
                            text), encoding="utf-8")


def main() -> None:
    match sys.argv[1:]:
        case ["build", web, *rest]:
            _configuration()
            news = build(Path(web))
            if rest:
                Path(rest[0]).write_text(json.dumps(news, ensure_ascii=False), encoding="utf-8")
        case ["apply", path, folder, *web]:
            done = apply(json.loads(Path(path).read_text(encoding="utf-8")), web=Path(web[0]) if web else None)
            for number, text in done.items():
                text = text.replace("@", "@\u200b")  # que un @canal no mencione a un usuario de GitHub
                (Path(folder) / f"{int(number)}.md").write_text(text, encoding="utf-8")
        case ["notify", path]:
            notify(json.loads(Path(path).read_text(encoding="utf-8")))
        case ["export", target, repo] if re.fullmatch(r"[\w.-]+/[\w.-]+", repo):
            export(Path(target), repo)
        case _:
            sys.exit(__doc__)


if __name__ == "__main__":
    main()
