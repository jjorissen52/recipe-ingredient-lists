"""Publishing to GitHub Pages.

This server can't change the repository. It holds a token that can only start
the repository's publish job, and tells that job which approved recipes to
fetch from here. The job checks their sha256, builds and deploys.
"""

import base64
import hashlib
import logging
import time
from typing import Any

import httpx
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.utils import timezone

from core.models import Setting, Snapshot, User
from core.services import builds, catalog
from core.services.errors import RecipeError

API = f"https://api.github.com/repos/{settings.GITHUB_REPO}"
WORKFLOW = f"{API}/actions/workflows/deploy.yml"
KEY = "github_token"
logger = logging.getLogger(__name__)
_live: tuple[float, str | None] = (0, None)


def _box() -> Fernet:
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(f"github-token:{settings.SECRET_KEY}".encode()).digest()))


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "User-Agent": "recipe-server"}


def _message(r: httpx.Response) -> str:
    try:
        return str(r.json().get("message", ""))[:200]
    except (ValueError, AttributeError):
        return ""


def token() -> str:
    row = Setting.objects.filter(key=KEY).first()
    if not row:
        raise RecipeError(
            f"Publishing isn't connected to GitHub yet. The owner can do that at {settings.PUBLIC_URL}/accounts/"
        )
    try:
        return _box().decrypt(row.value.encode()).decode()
    except InvalidToken:
        raise RecipeError(
            "The saved GitHub token can't be read any more. Paste it again on the account page."
        ) from None


def connected() -> bool:
    return Setting.objects.filter(key=KEY).exists()


def save_token(user: User, value: str) -> None:
    """Keeps a token only if it can start the publish job and can't change files."""
    catalog.need_owner(user)
    value = value.strip()
    if not value.startswith("github_pat_"):
        raise RecipeError(
            "That isn't a fine-grained token. Those start with github_pat_ and can be limited to one repository."
        )
    with httpx.Client(headers=_headers(value), timeout=20) as github:
        # GitHub checks that a request is complete before it checks permission,
        # so these are complete but name a commit and a branch that don't exist.
        # Neither can change or start anything, whatever the token allows.
        write = github.post(f"{API}/git/refs", json={"ref": "refs/heads/permission-check", "sha": "0" * 40})
        start = github.post(f"{WORKFLOW}/dispatches", json={"ref": "permission-check-no-such-branch"})
    said = [(r.status_code, _message(r)) for r in (write, start)]
    logger.info("checked a GitHub token: files %s, jobs %s", *said)
    if write.status_code == 401:
        raise RecipeError("GitHub doesn't accept that token. Copy it again, or make a new one.")
    if "does not exist" in said[0][1]:
        raise RecipeError(
            "That token can change files in the repository. Make one with only Actions set to Read and write."
        )
    if write.status_code not in (403, 404):
        raise RecipeError(
            f"Couldn't tell whether that token can change files, so it wasn't kept. GitHub said: {said[0]}"
        )
    if start.status_code != 422 or "No ref found" not in said[1][1]:
        raise RecipeError(
            f"That token can't start the publish job. Give it this repository, with Actions set to Read and write. GitHub said: {said[1]}"
        )
    Setting.objects.update_or_create(key=KEY, defaults={"value": _box().encrypt(value.encode()).decode()})
    catalog.log(user, "connected GitHub")


def live_sha(fresh: bool = False) -> str | None:
    """The sha of the recipes that are public right now, or None before the first publish from here."""
    global _live
    if not fresh and time.monotonic() - _live[0] < 30 and _live[0]:
        return _live[1]
    try:
        r = httpx.get(f"{settings.PAGES_URL}/snapshot/snapshot.json", params={"t": int(time.time())}, timeout=20)
    except httpx.HTTPError:
        raise RecipeError("Couldn't reach the public site to see what's on it.") from None
    if r.status_code not in (200, 404):
        raise RecipeError(f"The public site answered {r.status_code}.")
    _live = (time.monotonic(), hashlib.sha256(r.content).hexdigest() if r.status_code == 200 else None)
    return _live[1]


def pending() -> dict[str, Any]:
    now = catalog.current()
    live = live_sha(fresh=True)
    # Before the first publish, the public site has the recipes this server started from.
    public = Snapshot.objects.filter(sha=live).first() if live else Snapshot.objects.last()
    same = live == now.sha
    changes = (
        catalog.compare(catalog.data_of(public), catalog.data_of(now))
        if public
        else ["The public site has recipes this server doesn't know."]
    )
    return {
        "up_to_date": same,
        "version": now.pk,
        "changes": [] if same else changes or ["No recipe changes"],
        "code": now.sha[:10],
        "github_connected": connected(),
        "public_site": settings.PAGES_URL,
    }


def publish(user: User, code: str) -> dict[str, Any]:
    catalog.need_owner(user)
    now = catalog.current()
    if code.strip() != now.sha[:10]:
        raise RecipeError(
            "That code isn't for the current main list. Look at the changes again, then publish with the new code."
        )
    key = token()
    # The same build GitHub will do. If it breaks here, don't send it.
    if not builds.site.wait(90) or builds.site.built_sha != now.sha:
        raise RecipeError(
            f"Not published, because the site doesn't build: {builds.site.error or 'it is still building; try again in a minute'}"
        )
    now.publish_requested_at = timezone.now()
    now.save(update_fields=["publish_requested_at"])
    r = httpx.post(
        f"{WORKFLOW}/dispatches",
        headers=_headers(key),
        json={"ref": "master", "inputs": {"snapshot": now.sha}},
        timeout=20,
    )
    if r.status_code not in (200, 204):
        raise RecipeError(
            f"GitHub wouldn't start the publish job ({r.status_code}). The token may have expired; the owner can replace it at {settings.PUBLIC_URL}/accounts/"
        )
    catalog.log(user, "published", f"version {now.pk}")
    return {"started": True, "version": now.pk, "note": "It takes about a minute. Check publish_status."}


def status() -> dict[str, Any]:
    now = catalog.current()
    live = live_sha(fresh=True)
    public = Snapshot.objects.filter(sha=live).first() if live else None
    result: dict[str, Any] = {
        "main_list_version": now.pk,
        "public_version": public.pk if public else None,
        "up_to_date": live == now.sha,
        "github_connected": connected(),
    }
    if connected():
        r = httpx.get(f"{WORKFLOW}/runs", headers=_headers(token()), params={"per_page": 1}, timeout=20)
        if r.status_code == 200 and (runs := r.json()["workflow_runs"]):
            run = runs[0]
            result["last_job"] = {
                "state": run["conclusion"] or run["status"],
                "started": run["created_at"],
                "link": run["html_url"],
            }
        elif r.status_code == 401:
            result["last_job"] = "GitHub no longer accepts the saved token"
    return result
