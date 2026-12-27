"""Versión para GitHub Pages: sin servidor ni base de datos.

python -m radar.site build WEB [NUEVAS]    lee fuentes.txt y actualiza WEB/data.json
python -m radar.site notify NUEVAS         envía los avisos con el secreto RADAR_PUSH
python -m radar.site export DESTINO REPO   prepara el repositorio público
"""
import json
import os
import re
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

from . import net
from .config import ROOT
from .listing import FILE, read_list
from .providers import PROVIDERS, ProviderError

KEEP = 100  # publicaciones por canal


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
        source.update(name=channel.name, url=channel.url, last_check_at=stamp, error=None)
        sources.append(source)
        try:
            result = provider.fetch(SimpleNamespace(
                external_id=channel.external_id, feed_url=channel.feed_url, avatar_url=source["avatar"],
                extra={}, etag=None, last_modified=None))
        except ProviderError as exc:
            source["error"] = str(exc)
            print(f"{channel.name}: {exc}")
            continue
        source["last_success_at"] = stamp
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
            source["items"].append(entry)
            if oldest and published >= oldest:
                news.append({"title": f"Nueva publicación en {provider.name}", "body": f"{channel.name}\n{item.title[:300]}",
                             "url": item.url, "id": f"{provider.key}:{item.external_id}",
                             "tag": f"{provider.key}:{item.external_id}", "image": item.thumbnail_url})
        source["items"] = sorted(source["items"], key=lambda i: i["published_at"], reverse=True)[:KEEP]
        print(f"{channel.name}: {len(source['items'])} publicaciones")
    for problem in problems:
        print(f"Omitida {problem}")
    data.update(sources=sources, generated_at=stamp)
    target.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    return news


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
        case ["notify", path]:
            notify(json.loads(Path(path).read_text(encoding="utf-8")))
        case ["export", target, repo] if re.fullmatch(r"[\w.-]+/[\w.-]+", repo) and repo.split("/")[1]:
            export(Path(target), repo)
        case _:
            sys.exit(__doc__)


if __name__ == "__main__":
    main()
