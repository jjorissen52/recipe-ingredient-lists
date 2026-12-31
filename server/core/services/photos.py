"""Photos people send: cropped square, shrunk, and stripped of location data."""

import hashlib
import io
import ipaddress
import logging
import socket
from urllib.parse import urlsplit

import httpx
from PIL import Image, ImageOps, UnidentifiedImageError
from pillow_heif import register_heif_opener

from core.models import Photo
from core.services.errors import RecipeError

register_heif_opener()
Image.MAX_IMAGE_PIXELS = 100_000_000
SIZE = 720
BIGGEST = 25 * 1024 * 1024
logger = logging.getLogger(__name__)


def store(raw: bytes) -> Photo:
    try:
        with Image.open(io.BytesIO(raw)) as opened:
            if opened.width * opened.height > Image.MAX_IMAGE_PIXELS:
                raise RecipeError("That picture is too large.")
            image = ImageOps.exif_transpose(opened).convert("RGB")
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise RecipeError("That file isn't a picture this can read.") from None
    side = min(SIZE, *image.size)
    image = ImageOps.fit(image, (side, side), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    image.save(out, "WEBP", quality=82, method=6)  # a new file, so nothing from the original's metadata survives
    webp = out.getvalue()
    sha = hashlib.sha256(webp).hexdigest()
    return Photo.objects.get_or_create(sha=sha, defaults={"webp": webp, "width": side, "height": side})[0]


def _public_address(host: str) -> str:
    """The address to connect to, refusing anything on this network."""
    try:
        found = {row[4][0] for row in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)}
    except (OSError, UnicodeError):
        raise RecipeError("Couldn't find that photo's address.") from None
    if not found or not all(ipaddress.ip_address(a).is_global for a in found):
        raise RecipeError("That photo's address isn't on the public web.")
    return sorted(found, key=lambda a: ":" in a)[0]


def fetch(url: str) -> bytes:
    """Downloads a photo a chat app attached. Connects to the very address that was checked, and follows nothing."""
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname or parts.port not in (None, 443) or parts.username:
        raise RecipeError("The photo needs an ordinary https address.")
    address = _public_address(parts.hostname)
    target = httpx.URL(url).copy_with(host=address)
    raw = bytearray()
    try:
        with (
            httpx.Client(timeout=30, follow_redirects=False, trust_env=False) as web,
            web.stream("GET", target, headers={"Host": parts.hostname, "User-Agent": "recipe-server"}, extensions={"sni_hostname": parts.hostname}) as r,
        ):  # fmt: skip
            if r.status_code != 200:
                logger.warning("photo download from %s answered %s", parts.hostname, r.status_code)
                raise RecipeError(
                    f"The photo couldn't be downloaded ({r.status_code}). Attach it again, or use photo_link."
                )
            for piece in r.iter_bytes():
                raw += piece
                if len(raw) > BIGGEST:
                    raise RecipeError("That photo is over 25 MB.")
    except httpx.HTTPError as e:
        logger.warning("photo download from %s failed: %s", parts.hostname, type(e).__name__)
        raise RecipeError("The photo couldn't be downloaded. Attach it again, or use photo_link.") from None
    return bytes(raw)
