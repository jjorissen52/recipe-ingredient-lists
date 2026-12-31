"""The main list: suggestions, approvals, history and undo.

The main list is the newest Snapshot. Suggestions sit beside it and change
nothing until the owner approves one, which makes a new snapshot.
"""

import copy
import difflib
import hashlib
import json
import re
import subprocess
from typing import Any

import jsonpatch
from django.conf import settings
from django.db import IntegrityError, transaction

from core.models import Event, Photo, Snapshot, Suggestion, User
from core.services import node
from core.services.errors import RecipeError

ID = re.compile(r"^[a-z0-9-]+/[a-z0-9-]+$")
LIST = "one-pot-recipes"
RESERVED = {"tools", "published", "snapshot", "plan", "shop", "suggested"}


def dump(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def digest(value: Any) -> str:
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(text.encode()).hexdigest()


def log(user: User | None, action: str, target: str = "", detail: str = "") -> None:
    Event.objects.create(user=user, action=action, target=target, detail=detail[:300])


def need_owner(user: User) -> None:
    if not user.is_owner:
        raise RecipeError("Only the owner can do that. Your suggestion waits until they look at it.")


def full_id(name: str) -> str:
    """Accepts a slug, a list/slug, or the recipe's web address."""
    name = name.strip().split("?")[0].rstrip("/")
    if "://" in name:
        name = "/".join(name.split("/")[-2:])
    name = name if "/" in name else f"{LIST}/{name}"
    if not ID.match(name) or name.split("/")[0] in RESERVED:
        raise RecipeError(f"{name!r} isn't a recipe address like {LIST}/hash-brown-casserole")
    return name


# --- the main list --------------------------------------------------------------


def seed() -> Snapshot:
    """Starts the main list from the recipes this server was built with. Does nothing after the first time."""
    if first := Snapshot.objects.first():
        return first
    done = subprocess.run(
        ["node", str(settings.REPO_DIR / "recipes/tools/snapshot.mjs"), "export"],
        capture_output=True,
        text=True,
        check=True,
    )
    return _store(json.loads(done.stdout), None, "Recipes from the repository")


def _store(data: dict[str, Any], user: User | None, note: str) -> Snapshot:
    body = dump(data)
    return Snapshot.objects.create(body=body, sha=digest(body), created_by=user, note=note[:300])


def current() -> Snapshot:
    return Snapshot.objects.first() or seed()


def data_of(snapshot: Snapshot) -> dict[str, Any]:
    return json.loads(snapshot.body)


def ordered(data: dict[str, Any]) -> list[dict[str, Any]]:
    ids = [i for i in data["order"] if i in data["recipes"]]
    ids += [i for i in data["recipes"] if i not in ids]
    return [data["recipes"][i] for i in ids]


def check(recipe: Any) -> list[str]:
    if not isinstance(recipe, dict):
        return ["the recipe must be a JSON object"]
    return node.run("validate", recipe=recipe)["problems"]


def _place(ids: list[str], recipes: dict[str, Any], recipe_id: str, after: str) -> list[str]:
    """After the recipe asked for, else where it already is, else at the end of its category."""
    if not after and recipe_id in ids:
        return ids
    rest = [i for i in ids if i != recipe_id]
    if after and after not in rest:
        raise RecipeError(f"can't place it after {after}, which isn't in the main list")
    if not after:
        group = recipes[recipe_id]["group"]
        after = next((i for i in reversed(rest) if recipes.get(i, {}).get("group") == group), rest[-1] if rest else "")
    at = rest.index(after) + 1 if after else 0
    return [*rest[:at], recipe_id, *rest[at:]]


def _book_from_order(data: dict[str, Any], entries: dict[str, dict[str, Any]]) -> None:
    """The book always follows the main list's order."""
    lists = data["book"]["list"]
    data["book"]["recipes"] = [
        entries.get(i) or {"slug": i.split("/")[1]} for i in data["order"] if i.split("/")[0] == lists
    ]


def apply(data: dict[str, Any], s: Suggestion) -> dict[str, Any]:
    """The main list as it would be with this suggestion in it."""
    data = copy.deepcopy(data)
    entries = {f"{data['book']['list']}/{e['slug']}": e for e in data["book"]["recipes"]}
    paths = data["paths"]
    rid = s.recipe_id
    if s.kind == Suggestion.Kind.REMOVE:
        if s.redirect_to not in data["recipes"] or s.redirect_to == rid:
            raise RecipeError(f"{s.redirect_to} isn't in the main list, so the printed code would lead nowhere")
        del data["recipes"][rid]
        data["photos"].pop(rid, None)
        data["order"] = [i for i in data["order"] if i != rid]
        entries.pop(rid, None)
        paths["redirects"] = {k: s.redirect_to if v == rid else v for k, v in paths["redirects"].items()}
        paths["redirects"][rid] = s.redirect_to
    else:
        data["recipes"][rid] = s.recipe
        data["order"] = _place([i for i in data["order"] if i in data["recipes"]], data["recipes"], rid, s.after)
        if s.photo_id:
            data["photos"][rid] = {"sha": s.photo_id, "width": s.photo.width, "height": s.photo.height}
        if s.kind == Suggestion.Kind.NEW or s.book:
            entries[rid] = {"slug": rid.split("/")[1], **s.book}
        if rid not in paths["pages"]:
            paths["pages"] = sorted([*paths["pages"], rid])
        paths["redirects"].pop(rid, None)
    _book_from_order(data, entries)
    return data


# --- suggestions ----------------------------------------------------------------


def waiting() -> list[Suggestion]:
    return list(Suggestion.objects.filter(status=Suggestion.Status.WAITING).select_related("created_by", "photo"))


def waiting_for(recipe_id: str) -> Suggestion | None:
    return Suggestion.objects.filter(status=Suggestion.Status.WAITING, recipe_id=recipe_id).first()


def get_suggestion(number: int) -> Suggestion:
    if not (s := Suggestion.objects.filter(pk=number).select_related("created_by", "photo").first()):
        raise RecipeError(f"there is no suggestion {number}")
    return s


def _may_edit(user: User, s: Suggestion) -> None:
    if not user.is_owner and s.created_by_id != user.pk:
        raise RecipeError(f"{s.recipe_id} already has a suggestion waiting from someone else (number {s.pk}).")


def version_code(s: Suggestion) -> str:
    """Changes with anything about the suggestion, so an approval can only be for what was reviewed."""
    return digest(
        [
            s.pk,
            s.kind,
            s.recipe,
            s.photo_id,
            s.book,
            s.after,
            s.redirect_to,
            digest(_approved_recipe(s.recipe_id) or ""),
        ]
    )[:10]


def _approved_recipe(recipe_id: str) -> dict[str, Any] | None:
    return data_of(current())["recipes"].get(recipe_id)


def _check_book(recipe: dict[str, Any], book: dict[str, Any]) -> None:
    methods = [m["id"] for m in recipe["methods"]]
    if unknown := set(book) - {"also", "notes", "leaveOut"}:
        raise RecipeError(f"unknown book settings: {', '.join(sorted(unknown))}")
    asked = [*book.get("also", []), *[n.get("method") for n in book.get("notes", [])]]
    if wrong := [m for m in asked if m not in methods[1:]]:
        raise RecipeError(f"book pages name methods it doesn't have: {', '.join(map(str, wrong))}")


@transaction.atomic
def save(
    user: User, recipe: dict[str, Any], note: str = "", after: str = "", book: dict[str, Any] | None = None
) -> Suggestion:
    """Adds or updates the one waiting suggestion for a recipe."""
    if problems := check(recipe):
        raise RecipeError("Not saved. Fix these first:\n- " + "\n- ".join(problems))
    rid = full_id(f"{recipe['list']}/{recipe['slug']}")
    if rid.split("/")[0] != LIST:
        raise RecipeError(f'"list" must be "{LIST}"')
    approved = data_of(current())
    before = approved["recipes"].get(rid)
    if before is None and rid in approved["paths"]["redirects"]:
        raise RecipeError(f"{rid} is an old address that printed codes still use. Pick another slug.")
    after = full_id(after) if after else ""
    if after and after not in approved["recipes"]:
        raise RecipeError(f"{after} isn't in the main list")
    if book:
        _check_book(recipe, book)
    s = waiting_for(rid)
    if s:
        _may_edit(user, s)
        if s.kind == Suggestion.Kind.REMOVE:
            raise RecipeError(f"suggestion {s.pk} is to remove this recipe; withdraw it first")
    else:
        s = Suggestion(recipe_id=rid, created_by=user)
    s.kind = Suggestion.Kind.CHANGE if before else Suggestion.Kind.NEW
    s.recipe = recipe
    s.base = digest(before) if before else ""
    s.note = note[:300] or s.note
    s.after = after or s.after
    if book is not None:
        s.book = book
    return _save(s, user, "suggested")


def _save(s: Suggestion, user: User, action: str) -> Suggestion:
    try:
        with transaction.atomic():
            s.save()
    except IntegrityError:
        raise RecipeError("someone just suggested a change to this recipe; look at theirs first") from None
    log(user, action, s.recipe_id, f"suggestion {s.pk} ({s.kind}) {s.note}".strip())
    return s


def edit(user: User, name: str, changes: list[Any], note: str = "") -> Suggestion:
    """Small edits as a JSON Patch, on top of the waiting suggestion if there is one."""
    rid = full_id(name)
    s = waiting_for(rid)
    start = s.recipe if s else _approved_recipe(rid)
    if start is None:
        raise RecipeError(f"there is no recipe {rid}")
    try:
        recipe = jsonpatch.apply_patch(start, changes)
    except (jsonpatch.JsonPatchException, jsonpatch.JsonPointerException, TypeError, KeyError) as e:
        raise RecipeError(f"those changes don't fit the recipe: {e}") from None
    if (recipe.get("list"), recipe.get("slug")) != (start["list"], start["slug"]):
        raise RecipeError(
            "a recipe's list and slug can't change, because printed codes use them. Change the title instead."
        )
    return save(user, recipe, note)


@transaction.atomic
def suggest_removal(user: User, name: str, redirect_to: str, note: str = "") -> Suggestion:
    rid, target = full_id(name), full_id(redirect_to)
    approved = data_of(current())
    if rid not in approved["recipes"]:
        raise RecipeError(f"{rid} isn't in the main list")
    if s := waiting_for(rid):
        raise RecipeError(f"suggestion {s.pk} is already waiting for this recipe; withdraw or settle it first")
    s = Suggestion(
        recipe_id=rid, kind=Suggestion.Kind.REMOVE, redirect_to=target, note=note[:300],
        base=digest(approved["recipes"][rid]), created_by=user,
    )  # fmt: skip
    apply(approved, s)
    return _save(s, user, "suggested")


def set_photo(user: User, recipe_id: str, photo: Photo) -> Suggestion:
    """A photo for the waiting suggestion, or a suggestion of its own for a recipe already in the list."""
    if not (s := waiting_for(recipe_id)):
        if not (recipe := _approved_recipe(recipe_id)):
            raise RecipeError(f"there is no recipe {recipe_id}")
        # The recipe itself is already approved, so it isn't checked again.
        s = Suggestion(
            recipe_id=recipe_id,
            kind=Suggestion.Kind.CHANGE,
            recipe=recipe,
            base=digest(recipe),
            note="New photo",
            created_by=user,
        )
    _may_edit(user, s)
    if s.kind == Suggestion.Kind.REMOVE:
        raise RecipeError("that recipe has a removal waiting")
    s.photo = photo
    return _save(s, user, "added photo")


def withdraw(user: User, number: int) -> Suggestion:
    return _settle(user, number, Suggestion.Status.WITHDRAWN)


def decline(user: User, number: int, reason: str = "") -> Suggestion:
    need_owner(user)
    return _settle(user, number, Suggestion.Status.DECLINED, reason)


@transaction.atomic
def _settle(user: User, number: int, status: str, reason: str = "") -> Suggestion:
    s = get_suggestion(number)
    _may_edit(user, s)
    if s.status != Suggestion.Status.WAITING:
        raise RecipeError(f"suggestion {number} is already {s.status}")
    s.status = status
    s.save()
    log(user, str(status), s.recipe_id, f"suggestion {number} {reason}".strip())
    return s


def changes_between(before: Any, after: Any) -> list[str]:
    """Readable line-by-line changes in a recipe."""

    def lines(value: Any) -> list[str]:
        return json.dumps(value, ensure_ascii=False, indent=1).splitlines() if value is not None else []

    found = difflib.unified_diff(lines(before), lines(after), lineterm="", n=2)
    return [line for line in found if not line.startswith(("---", "+++"))]


def review(number: int) -> dict[str, Any]:
    s = get_suggestion(number)
    before = _approved_recipe(s.recipe_id)
    result: dict[str, Any] = {
        "suggestion": s.pk, "recipe": s.recipe_id, "kind": s.kind, "status": s.status,
        "by": s.created_by.username if s.created_by else None, "note": s.note, "new_photo": bool(s.photo_id),
    }  # fmt: skip
    if s.kind == Suggestion.Kind.REMOVE:
        result["printed_codes_will_open"] = s.redirect_to
    elif s.kind == Suggestion.Kind.NEW:
        result["full_recipe"] = s.recipe
    else:
        result["changes"] = changes_between(before, s.recipe)
    if s.after:
        result["goes_after"] = s.after
    if s.book:
        result["book_pages"] = s.book
    if s.status == Suggestion.Status.WAITING:
        result["out_of_date"] = _out_of_date(s, before)
        result["code"] = version_code(s)
    return result


def _out_of_date(s: Suggestion, approved: dict[str, Any] | None) -> bool:
    return s.base != (digest(approved) if approved else "")


@transaction.atomic
def approve(user: User, number: int, code: str) -> Snapshot:
    need_owner(user)
    # Lock the newest snapshot, so two approvals can't both start from it.
    now = Snapshot.objects.select_for_update().order_by("-id").first() or seed()
    s = get_suggestion(number)
    if s.status != Suggestion.Status.WAITING:
        raise RecipeError(f"suggestion {number} is already {s.status}")
    if code.strip() != version_code(s):
        raise RecipeError(
            "That code isn't for what's there now. Review the suggestion again, then approve with its new code."
        )
    data = data_of(now)
    if _out_of_date(s, data["recipes"].get(s.recipe_id)):
        raise RecipeError(
            "The recipe changed after this suggestion was written. Save the suggestion again on top of the current recipe."
        )
    after = apply(data, s)
    verb = {"new": "Added", "change": "Changed", "remove": "Removed"}[s.kind]
    title = (s.recipe or data["recipes"][s.recipe_id])["title"]
    made = _store(after, user, f"{verb} {title}")
    s.status = Suggestion.Status.APPROVED
    s.save()
    log(user, "approved", s.recipe_id, f"suggestion {s.pk}, version {made.pk}")
    return made


# --- history --------------------------------------------------------------------


def compare(before: dict[str, Any], after: dict[str, Any]) -> list[str]:
    """What's different between two versions of the main list, one line each."""
    a, b = before["recipes"], after["recipes"]
    out = [f"Added: {b[i]['title']}" for i in b if i not in a]
    out += [f"Removed: {a[i]['title']}" for i in a if i not in b]
    out += [f"Changed: {b[i]['title']}" for i in b if i in a and a[i] != b[i]]
    out += [f"New photo: {b[i]['title']}" for i in b if i in a and before["photos"].get(i) != after["photos"].get(i)]
    kept = [i for i in before["order"] if i in b]
    if kept != [i for i in after["order"] if i in a]:
        out.append("Recipe order changed")
    if before["book"]["title"] != after["book"]["title"]:
        out.append(f"Book title: {after['book']['title']}")
    pages = [{e["slug"]: e for e in x["book"]["recipes"]} for x in (before, after)]
    out += [f"Book pages changed: {slug}" for slug in pages[1] if slug in pages[0] and pages[0][slug] != pages[1][slug]]
    return out


@transaction.atomic
def restore(user: User, version: int) -> Snapshot:
    """Undo: makes the main list what it was at an earlier version. Nothing is lost, since this is a new version."""
    need_owner(user)
    now = Snapshot.objects.select_for_update().order_by("-id").first() or seed()
    if not (old := Snapshot.objects.filter(pk=version).first()):
        raise RecipeError(f"there is no version {version}")
    if old.sha == now.sha:
        raise RecipeError("the main list already looks like that")
    data, latest = data_of(old), data_of(now)
    # Addresses that were ever public may be printed. Keep them working.
    public: set[str] = set()
    for body in Snapshot.objects.filter(publish_requested_at__isnull=False).values_list("body", flat=True):
        public.update(json.loads(body)["paths"]["pages"])
    known = {*data["paths"]["pages"], *data["paths"]["redirects"]}
    gone = sorted(p for p in latest["paths"]["pages"] if p in public and p not in known)
    if gone:
        raise RecipeError(
            "Going back would break these addresses, which may be printed: "
            + ", ".join(gone)
            + ". Suggest removing them instead, with a recipe for their codes to open."
        )
    made = _store(data, user, f"Went back to version {old.pk}")
    log(user, "restored", f"version {old.pk}", f"version {made.pk}")
    return made


@transaction.atomic
def set_book(user: User, title: str = "", order: list[str] | None = None) -> Snapshot:
    need_owner(user)
    now = Snapshot.objects.select_for_update().order_by("-id").first() or seed()
    data = data_of(now)
    if title.strip():
        data["book"]["title"] = title.strip()[:80]
    if order:
        ids = [full_id(i) for i in order]
        if sorted(ids) != sorted(data["recipes"]):
            missing, extra = set(data["recipes"]) - set(ids), set(ids) - set(data["recipes"])
            raise RecipeError(
                f"the order must name every recipe once. Missing: {sorted(missing)}. Not recipes: {sorted(extra)}"
            )
        entries = {f"{data['book']['list']}/{e['slug']}": e for e in data["book"]["recipes"]}
        data["order"] = ids
        _book_from_order(data, entries)
    if dump(data) == now.body:
        raise RecipeError("nothing to change")
    made = _store(data, user, "Changed the order" if order else "Renamed the book")
    log(user, "arranged", f"version {made.pk}")
    return made
