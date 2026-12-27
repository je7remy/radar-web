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
        url, _, name = (part.strip() for part in line.partition(" #"))
        provider = detect(url)
        try:
            channel = provider.offline(url)
        except ProviderError as exc:
            problems.append(f"{url}: {exc}")
            continue
        channel.name = name or channel.name
        channels.append((provider, channel))
    return channels, problems
