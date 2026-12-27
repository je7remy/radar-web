"""Lectura de fuentes.txt. No consulta la red ni la base de datos."""
from pathlib import Path

from .config import ROOT
from .providers import Channel, Provider, ProviderError, detect

FILE = ROOT / "fuentes.txt"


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
            if extra.get("revisar", "").isdigit():
                channel.review_days = min(int(extra["revisar"]), 30)
        except ProviderError as exc:
            problems.append(f"{url}: {exc}")
            continue
        channel.name = name or channel.name
        channels.append((provider, channel))
    return channels, problems


def format_line(channel: Channel) -> str:
    options = "".join(f" {k}={v}" for k, v in (("feed", channel.feed_url), ("avatar", channel.avatar_url),
                                               ("alias", channel.extra.get("handle") if channel.extra else None),
                                               ("revisar", str(channel.review_days) if channel.review_days != 1 else None))
                      if v and not any(c.isspace() for c in v))
    return f"{channel.url}{options} # {' '.join(channel.name.split())}"
