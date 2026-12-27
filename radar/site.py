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
from datetime import date, datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from zoneinfo import ZoneInfo

from . import net
from .config import ROOT, settings
from .listing import FILE, format_line, read_list
from .providers import ProviderError, detect

DEFAULT_RUMBLE = "https://openrss.org/rumble.com/{path}"
REVIEW_HOUR = 18  # hora local a partir de la cual se recuerda revisar los canales sin feed
KEEP = 100  # publicaciones por canal


def readable(provider, channel) -> bool:
    """Si hay de dónde leer el canal. Rumble y X solo se leen con un feed o un token que haya puesto el usuario."""
    if provider.key == "youtube" or channel.feed_url:
        return True
    if provider.key == "rumble":
        return settings.rumble_feed_template not in ("", DEFAULT_RUMBLE)
    return bool(settings.x_bearer_token or settings.x_feed_template)


def remind(source: dict, provider, channel, now: datetime) -> dict | None:
    """Deja un único recordatorio pendiente por canal y devuelve el nuevo, si toca. No afirma que haya novedades."""
    local = now.astimezone(ZoneInfo(os.environ.get("RADAR_TZ") or "America/Santo_Domingo"))
    last = source["items"][0]["external_id"].removeprefix("revisar:") if source["items"] else None
    if not channel.review_days:
        source["items"] = []
        return None
    if last and ((local.date() - date.fromisoformat(last)).days < channel.review_days or local.hour < REVIEW_HOUR):
        return None
    stamp = now.isoformat(timespec="seconds")
    return {"external_id": f"revisar:{local.date()}", "title": f"Toca revisar {channel.name} en {provider.name}",
            "url": channel.url, "thumbnail": None, "published_at": stamp, "detected_at": stamp, "reminder": True}


def build(web: Path, listing: Path = FILE) -> list[dict]:
    """Actualiza data.json conservando lo anterior si una fuente falla. Devuelve los avisos por enviar."""
    target = web / "data.json"
    data = json.loads(target.read_text(encoding="utf-8")) if target.is_file() else {"next_id": 1, "sources": []}
    previous = {(s["platform"], s["external_id"]): s for s in data["sources"]}
    now = datetime.now(timezone.utc)
    stamp = now.isoformat(timespec="seconds")
    sources, news = [], []
    channels, problems = read_list(listing)

    def new_id() -> int:
        data["next_id"] += 1
        return data["next_id"] - 1

    for provider, channel in channels:
        source = previous.get((provider.key, channel.external_id)) or {
            "id": new_id(), "platform": provider.key, "external_id": channel.external_id, "avatar": None,
            "last_success_at": None, "items": []}
        source["avatar"] = channel.avatar_url or source["avatar"]
        source.update(name=channel.name, url=channel.url, last_check_at=stamp, error=None)
        sources.append(source)
        source["review_days"] = None if readable(provider, channel) else channel.review_days
        if source["review_days"] is None:
            source["items"] = [i for i in source["items"] if not i.get("reminder")]
        else:
            if source["items"] and not source["items"][0].get("reminder"):
                continue  # tuvo feed: se conserva lo leído
            if entry := remind(source, provider, channel, now):
                source["items"] = [{"id": new_id(), **entry}]
                news.append({"title": entry["title"], "body": "Ábrelo para ver si hay algo nuevo.", "url": channel.url,
                             "id": f"{provider.key}:{entry['external_id']}", "tag": f"{provider.key}:{channel.external_id}"})
            continue
        try:
            result = provider.fetch(SimpleNamespace(
                external_id=channel.external_id, url=channel.url, feed_url=channel.feed_url,
                avatar_url=source["avatar"], extra=source.get("extra") or {}, etag=None, last_modified=None))
        except ProviderError as exc:
            source["error"] = str(exc)
            print(f"{channel.name}: {exc}")
            continue
        first_read = source["last_success_at"] is None
        source["last_success_at"] = stamp
        if result.extra:
            source["extra"] = result.extra
        source["avatar"] = source["avatar"] or result.avatar_url
        known = {i["external_id"] for i in source["items"]}
        oldest = min((i["published_at"] for i in source["items"]), default=None)
        for item in result.items:
            if item.external_id in known:
                continue
            known.add(item.external_id)
            published = min(item.published_at or now, now).isoformat(timespec="seconds")
            entry = {"id": new_id(), "external_id": item.external_id, "title": item.title, "url": item.url,
                     "thumbnail": item.thumbnail_url, "published_at": published, "detected_at": stamp}
            if first_read:
                entry["history"] = True  # ya estaba al agregar el canal: cuenta como completado
            source["items"].append(entry)
            if not first_read and published >= (oldest or ""):
                news.append({"title": f"Nueva publicación en {provider.name}", "body": f"{channel.name}\n{item.title[:300]}",
                             "url": item.url, "id": f"{provider.key}:{item.external_id}",
                             "tag": f"{provider.key}:{item.external_id}", "image": item.thumbnail_url})
        source["items"] = sorted(source["items"], key=lambda i: i["published_at"], reverse=True)[:KEEP]
        print(f"{channel.name}: {len(source['items'])} publicaciones")
    for problem in problems:
        print(f"Omitida {problem}")
    if set(previous) != {(s["platform"], s["external_id"]) for s in sources}:
        data["changed_at"] = stamp
    data.update(sources=sources, generated_at=stamp)
    target.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    return news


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
        if provider.key != "x":
            raise
        channel = provider.offline(url, feed)  # se agrega y mostrará que falta el token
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
            for payload in news[:20]:
                webpush({"endpoint": device["endpoint"], "keys": device["keys"]},
                        data=json.dumps(payload, ensure_ascii=False).encode(), vapid_private_key=device["vapid"],
                        vapid_claims={"sub": "https://github.com"}, ttl=86400, headers={"Urgency": "high"}, timeout=15)
            print(f"Dispositivo {number}: {len(news[:20])} avisos enviados")
        except Exception as exc:  # el mensaje podría contener la dirección del dispositivo
            status = getattr(getattr(exc, "response", None), "status_code", None)
            print(f"Dispositivo {number}: no se pudo enviar ({status or type(exc).__name__})")


def export(target: Path, repo: str) -> None:
    code = ["__init__.py", "config.py", "net.py", "listing.py", "site.py", "providers"]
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
