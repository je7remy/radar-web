"""Lectura de fuentes.txt. No consulta la red ni la base de datos."""
import re
from pathlib import Path

from .config import ROOT
from .providers import Channel, Provider, ProviderError, detect

FILE = ROOT / "fuentes.txt"
TOPIC = re.compile(r"[a-z0-9-]{1,60}")


def read_list(path: Path = FILE) -> tuple[list[tuple[Provider, Channel]], list[str]]:
    """Devuelve (canales, problemas)."""
    channels, problems = [], []
    for line in path.read_text(encoding="utf-8").splitlines() if path.is_file() else []:
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        address, _, name = (part.strip() for part in line.partition(" #"))
        url, *options = address.split()
        extra = dict(o.split("=", 1) for o in options if "=" in o)
        provider = detect(url)
        try:
            channel = provider.offline(url, extra.get("feed"))
            channel.avatar_url = extra.get("avatar")
            if extra.get("alias", "").startswith("@"):
                channel.extra["handle"] = extra["alias"]
            main, *more = extra.get("tema", "").split("+")
            if main and all(TOPIC.fullmatch(t) for t in (main, *more)):
                channel.extra["category"] = {"main": main, "more": more[:5]}
            if extra.get("revisar", "").isdigit():
                channel.review_days = min(int(extra["revisar"]), 30)
        except ProviderError as exc:
            problems.append(f"{url}: {exc}")
            continue
        channel.name = name or channel.name
        channels.append((provider, channel))
    return channels, problems


PRIVATE_SCHEMES = ("https://",)


def private_feeds(channels: list[tuple[Provider, Channel]], secret: str) -> list[str]:
    """Asigna los feeds del secreto RADAR_FEEDS ("CANAL FEED" por línea) y devuelve los problemas, sin citar su contenido."""
    problems, by_key = [], {(p.key, c.external_id): c for p, c in channels}
    for number, line in enumerate(secret.splitlines(), 1):
        if not (parts := line.split()) or line.lstrip().startswith("#"):
            continue
        if len(parts) != 2 or not parts[1].startswith(PRIVATE_SCHEMES):
            problems.append(f"línea {number}: debe ser CANAL y FEED (https://…), separados por un espacio")
            continue
        try:
            provider = detect(parts[0])
            channel = by_key.get((provider.key, provider.offline(parts[0]).external_id))
        except ProviderError:
            channel = None
        if provider.key == "youtube" or not channel:
            problems.append(f"línea {number}: ese canal no es de Rumble o X, o no está en la lista")
            continue
        channel.feed_url = parts[1]
    return problems


def format_line(channel: Channel) -> str:
    topic = (channel.extra or {}).get("category")
    options = "".join(f" {k}={v}" for k, v in (("feed", channel.feed_url), ("avatar", channel.avatar_url),
                                               ("alias", channel.extra.get("handle") if channel.extra else None),
                                               ("tema", topic and "+".join([topic["main"], *topic["more"]])),
                                               ("revisar", str(channel.review_days) if channel.review_days != 1 else None))
                      if v and not any(c.isspace() for c in v))
    return f"{channel.url}{options} # {' '.join(channel.name.split())}"
