"""Peticiones salientes con límites: solo http(s) público, tamaño y redirecciones acotadas."""
import ipaddress
import logging
import socket
from urllib.parse import urljoin, urlsplit

import httpx

from . import __version__
from .config import settings

logging.getLogger("httpx").setLevel(logging.WARNING)  # sus URLs incluyen la clave de API

MAX_BYTES = 5_000_000
USER_AGENT = f"RADAR/{__version__} (lector de feeds personal; {settings.contact.removeprefix('mailto:')})"


class UnsafeURL(ValueError):
    pass


def check_url(url: str) -> None:
    """Rechaza URLs que apunten a la red interna (SSRF)."""
    parts = urlsplit(url)
    if settings.allow_private_hosts and parts.scheme in ("http", "https"):
        return
    if parts.scheme != "https" or not parts.hostname:
        raise UnsafeURL("La dirección debe empezar por https://")
    if parts.username or parts.password or parts.port not in (None, 443):
        raise UnsafeURL("La dirección no puede llevar credenciales ni un puerto distinto")
    try:
        infos = socket.getaddrinfo(parts.hostname, 443, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError):
        raise httpx.ConnectError(f"No se pudo resolver {parts.hostname}")
    for info in infos:
        if not ipaddress.ip_address(info[4][0]).is_global:
            raise UnsafeURL("La dirección apunta a una red privada")


# Servicios push de Chrome/Edge/Brave, Firefox, Windows y Safari.
PUSH_HOSTS = ("fcm.googleapis.com", ".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com")


def valid_endpoint(url: str) -> bool:
    parts = urlsplit(url)
    if settings.allow_private_hosts:
        return parts.scheme in ("http", "https")
    host = parts.hostname or ""
    return parts.scheme == "https" and any(
        host.endswith(h) if h.startswith(".") else host == h for h in PUSH_HOSTS)


def get(url: str, *, params: dict | None = None, headers: dict | None = None) -> httpx.Response:
    headers = {"User-Agent": USER_AGENT, **(headers or {})}
    with httpx.Client(timeout=20, follow_redirects=False) as client:
        for _ in range(5):
            check_url(url)
            with client.stream("GET", url, params=params, headers=headers) as res:
                if res.is_redirect and "location" in res.headers:
                    url, params = urljoin(str(res.url), res.headers["location"]), None
                    continue
                body = bytearray()
                for chunk in res.iter_bytes():
                    body += chunk
                    if len(body) > MAX_BYTES:
                        raise httpx.ReadError("Respuesta demasiado grande")
                # El cuerpo ya está descomprimido: se quitan las cabeceras que dirían lo contrario.
                clean = [(k, v) for k, v in res.headers.items()
                         if k not in ("content-encoding", "content-length", "transfer-encoding")]
                return httpx.Response(res.status_code, headers=clean, content=bytes(body))
    raise httpx.TooManyRedirects("Demasiadas redirecciones")
