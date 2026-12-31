"""Photos people send: cropped square, shrunk, and stripped of location data."""

import hashlib
import io

from PIL import Image, ImageOps, UnidentifiedImageError
from pillow_heif import register_heif_opener

from core.models import Photo
from core.services.errors import RecipeError

register_heif_opener()
Image.MAX_IMAGE_PIXELS = 100_000_000
SIZE = 720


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
