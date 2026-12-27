"""Contrato común de las plataformas.

Para añadir una: crear una subclase de Provider y registrarla en providers/__init__.py.
El supervisor, la base de datos y los avisos no cambian (ver docs/ARQUITECTURA.md).
"""
from dataclasses import dataclass, field
from datetime import datetime

from ..core import AUTO


class ProviderError(Exception):
    """Fallo con un mensaje apto para mostrar al usuario."""

    def __init__(self, message: str, *, retryable: bool = False, retry_after: int | None = None):
        super().__init__(message)
        self.retryable = retryable
        self.retry_after = retry_after  # segundos
        self.extra: dict | None = None  # lo que sí se averiguó antes del fallo


@dataclass
class Channel:
    external_id: str
    name: str
    url: str
    avatar_url: str | None = None
    feed_url: str | None = None
    extra: dict = field(default_factory=dict)  # handle, about, topics y category si se conocen; lo demás es del proveedor
    review_days: int = 1  # canales sin feed: cada cuánto recordar que toca revisarlos (0 = nunca)


@dataclass
class Item:
    external_id: str
    title: str
    url: str
    published_at: datetime | None = None
    thumbnail_url: str | None = None
    text: str = ""  # texto completo, si el título lo recorta (X) o si hay descripción (Rumble)
    media: str | None = None  # "video" o "image", cuando la plataforma lo dice
    summary: str = ""  # comienzo de la descripción; solo se usa para reconocer el tema del canal


@dataclass
class FetchResult:
    items: list[Item]
    method: str
    channel_name: str | None = None
    avatar_url: str | None = None
    etag: str | None = None
    last_modified: str | None = None
    not_modified: bool = False
    extra: dict | None = None  # reemplaza a source.extra si el proveedor necesita recordar algo


class Provider:
    key: str
    name: str
    min_interval: int
    supports_search = False

    def mode(self, feed_url: str | None = None, verified: bool = False) -> str:
        """Modalidad: automática, por feed externo o recordatorio (cuando no hay de dónde leer)."""
        return AUTO

    @property
    def default_interval(self) -> int:
        raise NotImplementedError

    def resolve(self, raw: str, feed_url: str | None = None) -> Channel:
        """Convierte lo que pegó el usuario en un canal con identificador único."""
        raise NotImplementedError

    def offline(self, raw: str, feed_url: str | None = None) -> Channel:
        """Como resolve, pero sin red. Falla si el enlace no basta para identificar el canal."""
        return self.resolve(raw, feed_url)

    def fetch(self, source) -> FetchResult:
        """Devuelve las publicaciones recientes de una fuente registrada."""
        raise NotImplementedError

    def search(self, query: str) -> list[Channel]:
        raise ProviderError("Esta plataforma no permite buscar canales")

    def interval_for(self, source, load: float, dormant: bool = False) -> int:
        return max(self.min_interval, source.interval_minutes or self.default_interval)
