"""Builds the site on boiwonder, the draft book and the printable book.

All of it is made from the database, using the code this server came with. The
site is rebuilt in the background after every change; the last good one keeps
being served until the next is ready.
"""

import json
import logging
import os
import re
import secrets
import shutil
import subprocess
import threading
from pathlib import Path
from typing import Any

from django.conf import settings
from django.db import close_old_connections

from core.models import Photo, Suggestion
from core.services import catalog
from core.services.errors import RecipeError

logger = logging.getLogger(__name__)
IMAGES = "frontend/src/lib/assets/recipe-images"
CODE = ("recipes", "frontend", "book")
SKIP = shutil.ignore_patterns(
    "node_modules", "build", ".svelte-kit", "out", "static/recipes.json", "snapshot", "__pycache__"
)


def _run(where: Path, *command: str, timeout: int = 180, **env: str) -> str:
    done = subprocess.run(
        command, cwd=where, env={**os.environ, **env}, capture_output=True, text=True, timeout=timeout
    )
    if done.returncode:
        raise RecipeError((done.stderr.strip() or done.stdout.strip())[-1500:])
    return done.stdout


def _workspace(name: str, data: dict[str, Any], body: str) -> Path:
    """A fresh copy of the code with this version of the recipes in it."""
    work = settings.DATA_DIR / name
    shutil.rmtree(work, ignore_errors=True)
    for part in CODE:
        shutil.copytree(settings.REPO_DIR / part, work / part, ignore=SKIP)
    for part in ("frontend", "book"):
        (work / part / "node_modules").symlink_to(settings.REPO_DIR / part / "node_modules")
    folder = work / "incoming"
    (folder / "photos").mkdir(parents=True)
    (folder / "snapshot.json").write_text(body)
    for photo in Photo.objects.filter(sha__in=[p["sha"] for p in data["photos"].values()]):
        (folder / "photos" / f"{photo.sha}.webp").write_bytes(bytes(photo.webp))
    _run(work, "node", "recipes/tools/snapshot.mjs", "apply", str(folder), str(work))
    return work


def _put_photo(work: Path, recipe_id: str, webp: bytes, width: int, height: int) -> None:
    listing, slug = recipe_id.split("/")
    path = work / IMAGES / f"{recipe_id}.webp"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(webp)
    sizes = work / IMAGES / "dimensions.json"
    rows = [d for d in json.loads(sizes.read_text()) if (d["listName"], d["slug"]) != (listing, slug)]
    rows.append({"listName": listing, "slug": slug, "file": f"{recipe_id}.webp", "width": width, "height": height})
    sizes.write_text(json.dumps(rows))


def preview_id(s: Suggestion) -> str:
    return s.recipe_id if s.kind == Suggestion.Kind.NEW else f"{s.recipe_id}-suggested-{s.pk}"


def preview_url(s: Suggestion) -> str:
    return f"{settings.PUBLIC_URL}{settings.SITE_PATH}/{preview_id(s)}"


def _add_suggestions(work: Path, waiting: list[Suggestion]) -> None:
    rows = []
    for s in waiting:
        if s.kind == Suggestion.Kind.REMOVE:
            continue
        rid = preview_id(s)
        who = s.created_by.username if s.created_by else "someone"
        label = f"{'New' if s.kind == Suggestion.Kind.NEW else 'A change'} from {who}."
        rows.append(
            {"recipe": {**s.recipe, "slug": rid.split("/")[1]}, "about": {"id": s.pk, "label": label, "note": s.note}}
        )
        if s.photo:
            _put_photo(work, rid, bytes(s.photo.webp), s.photo.width, s.photo.height)
        elif rid != s.recipe_id and (now := work / IMAGES / f"{s.recipe_id}.webp").exists():
            size = next(
                (
                    d
                    for d in json.loads((work / IMAGES / "dimensions.json").read_text())
                    if f"{d['listName']}/{d['slug']}" == s.recipe_id
                ),
                {},
            )
            _put_photo(work, rid, now.read_bytes(), size.get("width", 720), size.get("height", 720))
    (work / "recipes/suggestions.json").write_text(json.dumps(rows))


class SiteBuilder:
    """Rebuilds the site when something changes, one build at a time."""

    def __init__(self) -> None:
        self.root: Path | None = None  # what's being served
        self.built_sha = ""
        self.error = ""
        self._wanted = threading.Event()
        self._idle = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if not self._thread:
            shutil.rmtree(settings.DATA_DIR / "sites", ignore_errors=True)
            self._thread = threading.Thread(target=self._loop, daemon=True, name="site-builder")
            self._thread.start()
            self.changed()

    def changed(self) -> None:
        self._idle.clear()
        self._wanted.set()

    def wait(self, seconds: float) -> bool:
        """True once the site shows the latest changes."""
        return bool(self._thread) and self._idle.wait(seconds) and not self.error

    def _loop(self) -> None:
        while True:
            self._wanted.wait()
            self._wanted.clear()
            close_old_connections()
            try:
                self.build()
                self.error = ""
            except Exception as e:
                self.error = str(e)[-1500:]
                logger.exception("site build failed")
            close_old_connections()
            if not self._wanted.is_set():
                self._idle.set()

    def build(self) -> None:
        now = catalog.current()
        work = _workspace("work-site", catalog.data_of(now), now.body)
        _add_suggestions(work, catalog.waiting())
        _run(work / "frontend", "npm", "run", "build", NODE_ENV="production")
        sites = settings.DATA_DIR / "sites"
        new = sites / secrets.token_hex(6)
        new.mkdir(parents=True)
        shutil.copytree(work / "frontend/build", new / "site")
        site = settings.PUBLIC_URL + settings.SITE_PATH
        _run(work / "book", "node", "build.mjs", "full", "--web", site, str(new / "book"))
        if old := self.root:
            # A page someone has open still asks for the last build's files.
            keep, into = old / "site/_app/immutable", new / "site/_app/immutable"
            for file in keep.rglob("*"):
                if (
                    file.is_file()
                    and not (target := into / file.relative_to(keep)).exists()
                    and file.stat().st_nlink == 1
                ):
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.hardlink_to(file)
        self.root, self.built_sha = new, now.sha
        for other in sites.iterdir():
            if other != new:
                shutil.rmtree(other, ignore_errors=True)


site = SiteBuilder()

_book_lock = threading.Lock()
_check_lock = threading.Lock()


def fits_in_book(recipe: dict[str, Any], book: dict[str, Any]) -> dict[str, Any]:
    """Lays out just this recipe's pages, to see whether they fit at a readable size."""
    with _check_lock:
        work = settings.DATA_DIR / "work-check"
        if not work.exists():
            now = catalog.current()
            work = _workspace("work-check", catalog.data_of(now), now.body)
        rid = f"{recipe['list']}/{recipe['slug']}"
        path = work / "recipes" / f"{rid}.json"
        path.write_text(json.dumps(recipe))
        entry = {"slug": recipe["slug"], **book}
        (work / "book/books/check.json").write_text(
            json.dumps({"title": "Check", "list": recipe["list"], "recipes": [entry]})
        )
        done = subprocess.run(
            ["node", "build.mjs", "check"], cwd=work / "book", capture_output=True, text=True, timeout=90
        )
    pages = re.findall(r"^(TOO LONG|[\d.]+pt(?: tight)?) \S+ (\S+ (?:left|right))$", done.stdout, re.M)
    if not pages:
        said = re.search(r"^\w*Error: (.+)$", done.stderr, re.M)
        return {"fits": False, "problem": said[1] if said else done.stderr.strip()[-600:]}
    result: dict[str, Any] = {"fits": done.returncode == 0, "type_size_by_page": {page: size for size, page in pages}}
    notes = [json.loads(line) for line in re.findall(r"^NOTE (.+)$", done.stdout, re.M)]
    if missing := [{"method": n["method"], "left_out": n["missing"]} for n in notes if n["missing"]]:
        result["notes_leave_out"] = missing
        result["fix_notes"] = (
            'These steps change in that method, but its note doesn\'t say so. Add them to "instead", or, if a step really '
            'needs no change, give the reason under "unchanged" by step number. Then save again.'
        )
    if compare := [{"method": n["method"], "read_again": n["compare"]} for n in notes if n["compare"]]:
        result["notes_to_compare"] = compare  # several steps became one, which only a reader can judge
    return result


def book_file(token: str) -> Path | None:
    path = settings.DATA_DIR / "books" / f"{token}.pdf"
    return path if re.fullmatch(r"[0-9a-f]{40}", token) and path.exists() else None


def build_book() -> dict[str, Any]:
    """Makes the printable PDF of the main list. About 10 seconds."""
    with _book_lock:
        now = catalog.current()
        books = settings.DATA_DIR / "books"
        books.mkdir(parents=True, exist_ok=True)
        # The same recipes give the same link; the key keeps links from being guessed.
        token = catalog.digest(f"{settings.SECRET_KEY}{now.sha}")[:40]
        if not (books / f"{token}.pdf").exists():
            work = _workspace("work-book", catalog.data_of(now), now.body)
            _run(work / "book", "node", "build.mjs", "full")
            for old in books.iterdir():
                old.unlink()
            shutil.move(work / "book/out/full.pdf", books / f"{token}.pdf")
        size = (books / f"{token}.pdf").stat().st_size
    return {
        "version": now.pk,
        "sha": now.sha,
        "link": f"{settings.PUBLIC_URL}/files/book/{token}.pdf",
        "megabytes": round(size / 1e6),
    }
