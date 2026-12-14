"""Creating and editing a profile. At the run, only a first name and the 18+
box are asked for. A photo can be added afterwards from the profile page.
More fields (bio line, interests, Instagram) come in the MMP."""

import re
from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import HTMLResponse, RedirectResponse, Response

from app.auth import SignedInUser, UserWithProfile, safe_next
from app.backends import NotFound, get_backend
from app.photos import MAX_UPLOAD_BYTES, PhotoError, prepare_photo
from app.templating import templates

router = APIRouter()


def _form(request: Request, next_path: str, status_code: int = 200, **context):
    return templates.TemplateResponse(
        request, "profile_new.html", {"next": next_path, **context}, status_code=status_code
    )


@router.get("/profile/new", response_class=HTMLResponse)
def new_profile(
    request: Request,
    user: SignedInUser,
    next: str = "/",
):
    next_path = safe_next(next)
    if get_backend().get_own_profile(user.access_token, user.id):
        return RedirectResponse(next_path, status_code=303)
    return _form(request, next_path)


@router.post("/profile/new")
def create_profile(
    request: Request,
    user: SignedInUser,
    first_name: Annotated[str, Form()],
    next: Annotated[str, Form()] = "/",
    is_18_plus: Annotated[bool, Form()] = False,
):
    next_path = safe_next(next)
    first_name = first_name.strip()

    errors = []
    if not 1 <= len(first_name) <= 50:
        errors.append("Add your first name (up to 50 characters).")
    if not is_18_plus:
        errors.append("Run It Back is for people 18 and over.")
    if errors:
        return _form(request, next_path, 400, first_name=first_name, errors=errors)

    get_backend().save_own_profile(user.access_token, user.id, first_name)
    return RedirectResponse(next_path, status_code=303)


def _profile_page(request: Request, user, status_code: int = 200, **context):
    profile = get_backend().get_own_profile(user.access_token, user.id)
    return templates.TemplateResponse(
        request, "profile.html", {"profile": profile, **context}, status_code=status_code
    )


@router.get("/profile", response_class=HTMLResponse)
def edit_profile(request: Request, user: UserWithProfile, saved: str | None = None):
    return _profile_page(request, user, saved=saved)


@router.post("/profile")
def save_profile(
    request: Request,
    user: UserWithProfile,
    first_name: Annotated[str, Form()],
):
    first_name = first_name.strip()
    if not 1 <= len(first_name) <= 50:
        return _profile_page(
            request, user, 400, name_error="Add your first name (up to 50 characters)."
        )
    get_backend().save_own_profile(user.access_token, user.id, first_name)
    return RedirectResponse("/profile?saved=name", status_code=303)


@router.post("/profile/photo")
async def upload_photo(
    request: Request, user: UserWithProfile, photo: Annotated[UploadFile, File()]
):
    # Read one byte past the limit, so a huge file is refused without reading it all.
    data = await photo.read(MAX_UPLOAD_BYTES + 1)
    try:
        jpeg = prepare_photo(data)
    except PhotoError as error:
        return _profile_page(request, user, 400, photo_error=str(error))
    get_backend().set_own_photo(user.access_token, user.id, jpeg)
    return RedirectResponse("/profile?saved=photo", status_code=303)


@router.post("/profile/photo/remove")
def remove_photo(user: UserWithProfile):
    get_backend().remove_own_photo(user.access_token, user.id)
    return RedirectResponse("/profile?saved=photo_removed", status_code=303)


UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
PHOTO_NAME = re.compile(rf"^{UUID}\.jpg$")
OWNER_ID = re.compile(rf"^{UUID}$")


@router.get("/photos/{owner_id}/{name}")
def photo(owner_id: str, name: str, user: SignedInUser):
    """A profile photo, for anyone allowed to see that profile.

    Each upload gets a new name, so a given address always shows the same
    picture and browsers may keep it. "private" keeps shared caches out.
    """
    if not (OWNER_ID.match(owner_id) and PHOTO_NAME.match(name)):
        raise HTTPException(status_code=404, detail="Not found")
    try:
        found = get_backend().get_photo(user.access_token, user.id, f"{owner_id}/{name}")
    except NotFound:
        raise HTTPException(status_code=404, detail="Not found") from None
    if found.url:
        # Supabase: send the browser to a signed link that lasts an hour.
        return RedirectResponse(
            found.url, status_code=302, headers={"Cache-Control": "private, max-age=3000"}
        )
    return Response(
        found.data,
        media_type="image/jpeg",
        headers={"Cache-Control": "private, max-age=86400, immutable"},
    )
