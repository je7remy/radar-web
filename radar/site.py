"""Versión para GitHub Pages: sin servidor ni base de datos.

python -m radar.site build WEB [NUEVAS]    lee fuentes.txt y actualiza WEB/data.json
python -m radar.site apply PETICIONES CARPETA   atiende las peticiones hechas con el botón
python -m radar.site notify NUEVAS         envía los avisos con el secreto RADAR_PUSH
python -m radar.site export DESTINO REPO   prepara el repositorio público
"""
import json
import os
import re
import shutil
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from zoneinfo import ZoneInfo

from . import core, net
from .config import ROOT
from .listing import FILE, format_line, read_list
from .providers import ProviderError, detect

KEEP = 100  # publicaciones por canal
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
    sources, news = [], []
    channels, problems = read_list(listing)

    def add(source: dict, provider, kind: str, external_id: str, title: str, url: str, published: str, *,
            image: str | None = None, history: bool = False) -> None:
        entry = {"id": data["next_id"], "external_id": external_id, "kind": kind, "title": title, "url": url,
                 "thumbnail": image, "published_at": published, "detected_at": stamp}
        data["next_id"] += 1
        if history:
            entry["history"] = True  # ya estaba al agregar el canal: cuenta como completado
        else:
            key = f"{provider.key}:{external_id}"
            news.append(core.payload(kind, platform=provider.name, source=source["name"], title=title, url=url,
                                     tag=key, id=key, icon=source["avatar"], image=image))
        source["items"].append(entry)

    for provider, channel in channels:
        source = previous.get((provider.key, channel.external_id))
        if not source:
            source = {"id": data["next_id"], "platform": provider.key, "external_id": channel.external_id,
                      "avatar": None, "last_success_at": None, "items": []}
            data["next_id"] += 1
        source["avatar"] = channel.avatar_url or source["avatar"]
        source.update(name=channel.name, url=channel.url, error=None, review_days=channel.review_days)
        sources.append(source)
        last = max((i["published_at"] for i in source["items"] if _kind(i) == core.REVIEW), default=None)
        last_day = datetime.fromisoformat(last).astimezone(ZONE).date() if last else None
        due = core.reminder_due(last_day, now, ZONE, channel.review_days)

        def mode() -> str:
            return provider.mode(channel.feed_url, source.get("feed_verified", False))

        # Sin feed conocido solo se prueba una vez, junto con el recordatorio.
        if mode() != core.REMINDER or due or source.get("mode") is None:
            _read(source, provider, channel, now, stamp, add, quiet=mode() == core.REMINDER)
        source["mode"] = mode()
        if source["mode"] != core.REMINDER:
            source["items"] = [i for i in source["items"] if _kind(i) != core.REVIEW]
        elif due or not channel.review_days:
            source["items"] = [i for i in source["items"] if _kind(i) != core.REVIEW]
            if due:
                local = now.astimezone(ZONE).date()
                add(source, provider, core.REVIEW, f"revisar:{local}", core.reminder_text(channel.name, provider.name),
                    channel.url, stamp)
        source["items"] = sorted(source["items"], key=lambda i: i["published_at"], reverse=True)[:KEEP]
        print(f"{channel.name} ({provider.name}, {source['mode']}): {source['error'] or 'bien'}")
    for problem in problems:
        print(f"Omitida {problem}")
    if set(previous) != {(s["platform"], s["external_id"]) for s in sources}:
        data["changed_at"] = stamp
    data.update(sources=sources, generated_at=stamp)
    target.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    return news


def _read(source: dict, provider, channel, now: datetime, stamp: str, add, *, quiet: bool) -> None:
    """Lee una fuente. `quiet`: es solo una prueba, y que falle no es un error."""
    source["last_check_at"] = stamp
    try:
        result = provider.fetch(SimpleNamespace(
            external_id=channel.external_id, url=channel.url, feed_url=channel.feed_url, avatar_url=source["avatar"],
            extra=source.get("extra") or {}, etag=None, last_modified=None))
    except ProviderError as exc:
        source["error"] = None if quiet else str(exc)
        return
    first_read, source["last_success_at"] = source["last_success_at"] is None, stamp
    source["feed_verified"] = source.get("feed_verified", False) or result.method == "feed"
    if result.extra:
        source["extra"] = result.extra
    source["avatar"] = source["avatar"] or result.avatar_url
    known = {i["external_id"]: i for i in source["items"] if _kind(i) == core.POST}
    for item in result.items:
        if old := known.get(item.external_id):
            old.update(title=item.title or old["title"], thumbnail=item.thumbnail_url or old["thumbnail"])
    oldest = min((datetime.fromisoformat(i["published_at"]) for i in known.values()), default=None)
    for f in core.select_new(result.items, known, oldest=oldest, now=now, baseline_done=not first_read, since=None):
        add(source, provider, core.POST, f.item.external_id, f.item.title, f.item.url,
            (f.published or now).isoformat(timespec="seconds"), image=f.item.thumbnail_url, history=not f.is_new)


def apply(requests: list[dict], listing: Path = FILE) -> dict[int, str]:
    """Aplica a fuentes.txt las peticiones creadas por el botón. Devuelve la respuesta para cada una.

    Cada línea del cuerpo es "agregar ENLACE [FEED]", "quitar ENLACE" o "revisar ENLACE DÍAS". Cualquier otra cosa se ignora.
    """
    answers = {}
    for request in requests:
        if not request["title"].startswith("RADAR:"):
            continue
        lines = []
        for raw in request["body"].splitlines()[:30]:
            verb, *args = raw.split()[:3] or [""]
            if verb not in ("agregar", "quitar", "revisar") or not args:
                continue
            try:
                lines.append({"agregar": _add, "quitar": _remove, "revisar": _review}[verb](listing, *args))
            except ProviderError as exc:
                lines.append(f"No se pudo {verb} `{args[0][:200].replace('`', '')}`: {exc}")
        answers[request["number"]] = "\n".join(f"- {line}" for line in lines) or "No encontré ningún canal en la petición."
    return answers


def _add(listing: Path, url: str, feed: str | None = None) -> str:
    provider = detect(url)
    if feed:
        try:
            net.check_url(feed)
        except (net.UnsafeURL, net.httpx.HTTPError) as exc:
            raise ProviderError(f"el feed no es válido ({exc})")
    try:
        channel = provider.resolve(url, feed)
    except ProviderError:
        if provider.key == "youtube":
            raise
        channel = provider.offline(url, feed)
    known = {(p.key, c.external_id) for p, c in read_list(listing)[0]}
    if (provider.key, channel.external_id) in known:
        if not feed:
            return f"{channel.name} ya estaba en la lista."
        _remove(listing, url if provider.key != "youtube" else channel.url)
    text = listing.read_text(encoding="utf-8").rstrip("\n") if listing.is_file() else ""
    listing.write_text(f"{text}\n{format_line(channel)}\n".lstrip("\n"), encoding="utf-8")
    return f"{channel.name} ({provider.name}) agregado."


def _review(listing: Path, url: str, days: str = "") -> str:
    provider = detect(url)
    target = provider.offline(url).external_id
    found = next((c for p, c in read_list(listing)[0] if (p.key, c.external_id) == (provider.key, target)), None)
    if not found or not days.isdigit():
        return "No encontré ese canal o la frecuencia no es válida."
    found.review_days = min(int(days), 30)
    _remove(listing, url)
    with listing.open("a", encoding="utf-8") as file:
        file.write(format_line(found) + "\n")
    return f"{found.name}: " + ("sin recordatorios." if not found.review_days else "recordatorio diario." if found.review_days == 1
                               else f"recordatorio cada {found.review_days} días.")


def _remove(listing: Path, url: str, *_: str) -> str:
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
        return "Ese canal no estaba en la lista."
    listing.write_text("\n".join(kept) + "\n", encoding="utf-8")
    return "Canal quitado."


def notify(news: list[dict]) -> None:
    """RADAR_PUSH lleva una línea JSON por dispositivo. Nunca se imprime su contenido."""
    lines = [line for line in os.environ.get("RADAR_PUSH", "").splitlines() if line.strip()]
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
    policy = ("default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; "
              "img-src 'self' https: data:; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'")
    text = index.read_text(encoding="utf-8").replace('<html lang="es">', f'<html lang="es" data-repo="{repo}">')
    index.write_text(re.sub(r'(<meta charset="utf-8">)', rf'\1\n<meta http-equiv="Content-Security-Policy" content="{policy}">',
                            text), encoding="utf-8")


def main() -> None:
    match sys.argv[1:]:
        case ["build", web, *rest]:
            news = build(Path(web))
            if rest:
                Path(rest[0]).write_text(json.dumps(news, ensure_ascii=False), encoding="utf-8")
        case ["apply", path, folder]:
            for number, text in apply(json.loads(Path(path).read_text(encoding="utf-8"))).items():
                (Path(folder) / f"{int(number)}.md").write_text(text, encoding="utf-8")
        case ["notify", path]:
            notify(json.loads(Path(path).read_text(encoding="utf-8")))
        case ["export", target, repo] if re.fullmatch(r"[\w.-]+/[\w.-]+", repo):
            export(Path(target), repo)
        case _:
            sys.exit(__doc__)


if __name__ == "__main__":
    main()
