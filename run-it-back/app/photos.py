"""Turning an uploaded picture into a small, safe profile photo.

Phone photos carry hidden EXIF data, often including where the photo was
taken. We never store the original: every upload is decoded, turned upright,
cropped to a square, shrunk, and saved as a fresh JPEG with no metadata.
"""

from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # what we accept from the phone
PHOTO_SIZE = 480  # pixels on each side of the stored square
ACCEPTED_FORMATS = {"JPEG", "PNG", "WEBP", "GIF", "MPO"}  # MPO: some phone cameras' JPEGs

# Refuse images that would take huge memory to decode (a "decompression bomb").
Image.MAX_IMAGE_PIXELS = 50_000_000


class PhotoError(Exception):
    """The upload isn't a picture we can use."""


def prepare_photo(data: bytes) -> bytes:
    if not data:
        raise PhotoError("Choose a photo to upload.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise PhotoError("That photo is too big. Try one under 10 MB.")
    try:
        with Image.open(BytesIO(data)) as image:
            if image.format not in ACCEPTED_FORMATS:
                raise PhotoError("Use a JPEG, PNG or WebP photo.")
            image.seek(0)  # the first frame of a GIF
            upright = ImageOps.exif_transpose(image)
            square = ImageOps.fit(
                upright.convert("RGB"), (PHOTO_SIZE, PHOTO_SIZE), Image.Resampling.LANCZOS
            )
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError) as error:
        raise PhotoError("That file isn't a photo we can read.") from error

    out = BytesIO()
    # A fresh save with no exif= argument writes no metadata at all.
    square.save(out, "JPEG", quality=82, optimize=True, progressive=True)
    return out.getvalue()
