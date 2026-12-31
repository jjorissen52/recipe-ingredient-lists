"""Accounts, invitations and one-time links."""

import hashlib
import secrets
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.contrib.sessions.models import Session
from django.db import transaction
from django.utils import timezone
from oauth2_provider.models import get_access_token_model, get_grant_model, get_refresh_token_model

from core.models import Invite, PhotoLink, User
from core.services import catalog
from core.services.errors import RecipeError


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _member(username: str) -> User:
    if not (found := User.objects.filter(username__iexact=username.strip()).first()):
        raise RecipeError(f"there is no member called {username!r}")
    return found


def invite(owner: User, username: str = "") -> str:
    """A link to join, or for an existing member to set a new password. Works once, for a week."""
    catalog.need_owner(owner)
    member = _member(username) if username else None
    token = secrets.token_urlsafe(24)
    Invite.objects.create(digest=_hash(token), user=member, expires_at=timezone.now() + timedelta(days=7))
    catalog.log(owner, "invited", member.username if member else "a new member")
    return f"{settings.PUBLIC_URL}/accounts/join/{token}/"


def find_invite(token: str) -> tuple[str, Invite | None]:
    """'owner' for the setup link while there's no owner, 'member' for an open invitation, else ''."""
    setup = settings.OWNER_SETUP_TOKEN
    if setup and secrets.compare_digest(token.encode(), setup.encode()):
        return ("", None) if User.objects.filter(is_owner=True).exists() else ("owner", None)
    found = (
        Invite.objects.filter(digest=_hash(token), used_at=None, expires_at__gt=timezone.now())
        .select_related("user")
        .first()
    )
    return ("member", found) if found else ("", None)


@transaction.atomic
def redeem(token: str, username: str, password: str) -> User:
    kind, found = find_invite(token)
    if not kind:
        raise RecipeError("This link was already used or has expired.")
    if found and not Invite.objects.filter(pk=found.pk, used_at=None).update(used_at=timezone.now()):
        raise RecipeError("This link was already used.")
    if found and found.user:
        user = found.user
        user.set_password(password)
        user.is_active = True
        user.save()
        user.passkeys.all().delete()  # whoever had the old way in shouldn't keep it
        disconnect(user)
    else:
        user = User.objects.create_user(username=username, password=password, is_owner=kind == "owner")
    catalog.log(user, "joined" if not (found and found.user) else "set a new password", user.username)
    return user


def disconnect(user: User) -> None:
    """Signs the member out of every browser and chat app."""
    for model in (get_refresh_token_model(), get_access_token_model(), get_grant_model()):
        model.objects.filter(user=user).delete()
    for session in Session.objects.filter(expire_date__gt=timezone.now()):
        if session.get_decoded().get("_auth_user_id") == str(user.pk):
            session.delete()


def members() -> list[dict[str, Any]]:
    return [
        {
            "name": u.username,
            "owner": u.is_owner,
            "active": u.is_active,
            "joined": u.date_joined.date(),
            "last_sign_in": u.last_login,
        }
        for u in User.objects.order_by("date_joined")
    ]


def remove(owner: User, username: str) -> None:
    catalog.need_owner(owner)
    member = _member(username)
    if member.is_owner:
        raise RecipeError("the owner can't be removed")
    member.is_active = False
    member.save()
    disconnect(member)
    catalog.log(owner, "removed member", member.username)


def photo_link(user: User, recipe_id: str) -> str:
    token = secrets.token_urlsafe(24)
    PhotoLink.objects.create(
        digest=_hash(token), recipe_id=recipe_id, user=user, expires_at=timezone.now() + timedelta(days=1)
    )
    return f"{settings.PUBLIC_URL}/photo/{token}/"


def find_photo_link(token: str) -> PhotoLink | None:
    return (
        PhotoLink.objects.filter(digest=_hash(token), used_at=None, expires_at__gt=timezone.now(), user__is_active=True)
        .select_related("user")
        .first()
    )
