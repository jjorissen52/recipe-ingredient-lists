"""Passkeys: signing in with a phone, computer or password manager instead of a password.

They belong to this exact host, so they never show up on the sites next door.
"""

import json
from typing import Any
from urllib.parse import urlsplit

import webauthn
from django.conf import settings
from django.contrib.sessions.backends.base import SessionBase
from django.utils import timezone
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.exceptions import WebAuthnException
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from core.models import Passkey, User
from core.services import catalog
from core.services.errors import RecipeError

HOST = urlsplit(settings.PUBLIC_URL).hostname or "localhost"
MOST = 20


def _remember(session: SessionBase, purpose: str, challenge: bytes) -> None:
    session[f"passkey-{purpose}"] = bytes_to_base64url(challenge)


def _recall(session: SessionBase, purpose: str) -> bytes:
    """Each challenge works once."""
    if not (kept := session.pop(f"passkey-{purpose}", None)):
        raise RecipeError("That took too long. Try again.")
    return base64url_to_bytes(kept)


def start_adding(user: User, session: SessionBase) -> dict[str, Any]:
    if user.passkeys.count() >= MOST:
        raise RecipeError("That's a lot of passkeys. Remove one first.")
    options = webauthn.generate_registration_options(
        rp_id=HOST,
        rp_name="Recipes",
        user_name=user.username,
        user_id=catalog.digest(f"passkey-user:{settings.SECRET_KEY}:{user.pk}").encode()[:32],
        exclude_credentials=[
            PublicKeyCredentialDescriptor(id=bytes(i)) for i in user.passkeys.values_list("credential_id", flat=True)
        ],
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.REQUIRED, user_verification=UserVerificationRequirement.REQUIRED
        ),
    )
    _remember(session, "add", options.challenge)
    return json.loads(webauthn.options_to_json(options))


def add(user: User, session: SessionBase, credential: dict[str, Any], device: str) -> Passkey:
    challenge = _recall(session, "add")
    try:
        made = webauthn.verify_registration_response(
            credential=credential,
            expected_challenge=challenge,
            expected_rp_id=HOST,
            expected_origin=settings.PUBLIC_URL,
            require_user_verification=True,
        )
    except (WebAuthnException, ValueError, KeyError, TypeError):
        raise RecipeError("That passkey couldn't be checked. Try again.") from None
    passkey, new = Passkey.objects.get_or_create(
        credential_id=made.credential_id,
        defaults={"user": user, "public_key": made.credential_public_key, "uses": made.sign_count, "name": device},
    )
    if not new:
        raise RecipeError("That passkey is already here.")
    catalog.log(user, "added passkey", device)
    return passkey


def start_sign_in(session: SessionBase) -> dict[str, Any]:
    # No names or lists: the browser offers whichever passkeys it has for this host.
    options = webauthn.generate_authentication_options(
        rp_id=HOST, user_verification=UserVerificationRequirement.REQUIRED
    )
    _remember(session, "sign-in", options.challenge)
    return json.loads(webauthn.options_to_json(options))


def sign_in(session: SessionBase, credential: dict[str, Any]) -> User:
    challenge = _recall(session, "sign-in")
    refused = RecipeError("That passkey doesn't work here. Use your password, then add it again on your account page.")
    try:
        found = (
            Passkey.objects.filter(credential_id=base64url_to_bytes(credential["id"]), user__is_active=True)
            .select_related("user")
            .first()
        )
        if not found:
            raise refused
        done = webauthn.verify_authentication_response(
            credential=credential,
            expected_challenge=challenge,
            expected_rp_id=HOST,
            expected_origin=settings.PUBLIC_URL,
            credential_public_key=bytes(found.public_key),
            credential_current_sign_count=found.uses,
            require_user_verification=True,
        )
    except (WebAuthnException, ValueError, KeyError, TypeError):
        raise refused from None
    found.uses, found.last_used = done.new_sign_count, timezone.now()
    found.save(update_fields=["uses", "last_used"])
    return found.user


def device_name(agent: str) -> str:
    for mark, name in (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Mac OS", "Mac"), ("Windows", "Windows"), ("CrOS", "Chromebook"), ("Linux", "Linux")):  # fmt: skip
        if mark in agent:
            return name
    return "Passkey"
