"""The MCP servers: thin adapters over core.services.

/mcp needs a household member's sign-in and acts as them. /mcp/public needs
nothing, and can only read the main list. Signatures stay flat (no nested
models or output schemas), because some chat apps reject anything else.
"""

import asyncio
import json
import re
from collections.abc import Callable
from typing import Annotated, Any

from django.conf import settings
from django.db import close_old_connections
from mcp.server import MCPServer
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.settings import AuthSettings
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import CallToolResult, TextContent, ToolAnnotations
from pydantic import AnyHttpUrl, WithJsonSchema

from core.mcp import guide
from core.mcp.tokens import DotTokenVerifier
from core.models import Event, Snapshot, Suggestion, User
from core.services import builds, catalog, household, node, photos, publish
from core.services.errors import RecipeError

READ = ToolAnnotations(read_only_hint=True)
WRITE = ToolAnnotations(read_only_hint=False, destructive_hint=False)
DECISION = ToolAnnotations(read_only_hint=False, destructive_hint=True)
SITE = settings.PUBLIC_URL + settings.SITE_PATH
# The shape ChatGPT fills in for a file attached to the chat, named in the tool's "openai/fileParams".
AttachedFile = Annotated[
    dict[str, Any],
    WithJsonSchema(
        {
            "type": "object",
            "properties": {name: {"type": "string"} for name in ("download_url", "file_id", "mime_type", "file_name")},
            "required": ["download_url", "file_id"],
            "additionalProperties": False,
        }
    ),
]


async def _call(fn: Callable[..., Any], *args: Any, **kwargs: Any) -> str:
    """Runs blocking work in its own thread, and passes on messages meant for the person."""

    def work() -> Any:
        close_old_connections()
        try:
            return fn(*args, **kwargs)
        finally:
            close_old_connections()

    try:
        result = await asyncio.to_thread(work)
    except RecipeError as e:
        raise ToolError(str(e)) from None
    return (
        result
        if isinstance(result, str)
        else json.dumps(result, ensure_ascii=False, separators=(",", ":"), default=str)
    )


def _user(write: bool = True) -> User:
    token = get_access_token()
    user = User.objects.filter(pk=int(token.subject), is_active=True).first() if token and token.subject else None
    if not user or not token:
        raise RecipeError("not signed in")
    if write and "recipes:write" not in token.scopes:
        raise RecipeError("This app was only allowed to read. Reconnect it and allow suggesting recipes.")
    return user


def _json(text: str, what: str, kind: type) -> Any:
    try:
        value = json.loads(text)
    except ValueError as e:
        raise RecipeError(f"{what} isn't valid JSON: {e}") from None
    if not isinstance(value, kind):
        raise RecipeError(f"{what} should be a JSON {'object' if kind is dict else 'list'}")
    return value


# --- reading, for both servers ---------------------------------------------------


def _main_list() -> dict[str, Any]:
    return catalog.data_of(catalog.current())


def _list(search: str) -> dict[str, Any]:
    words = search.lower().split()
    rows = []
    for r in catalog.ordered(_main_list()):
        text = " ".join([r["title"], r["group"], r["slug"], *[x["text"] for x in r["ingredients"]]]).lower()
        if all(w in text for w in words):
            rows.append(
                {"id": f"{r['list']}/{r['slug']}", "title": r["title"], "category": r["group"], "serves": r["servings"]}
            )
    return {"count": len(rows), "recipes": rows}


def _find(recipe: str) -> dict[str, Any]:
    rid = catalog.full_id(recipe)
    if not (found := _main_list()["recipes"].get(rid)):
        raise RecipeError(f"there is no recipe {rid} in the main list; list_recipes shows them")
    return found


def _read(recipe: str, method: str, version: str, servings: float) -> dict[str, Any]:
    found = _find(recipe)
    link = f"{SITE}/{found['list']}/{found['slug']}"
    return {**node.run("read", recipe=found, method=method, version=version, servings=max(servings, 0)), "link": link}


def _shop(recipes: list[str]) -> dict[str, Any]:
    entries = []
    for text in recipes:
        name, _, amount = text.partition("=")
        try:
            servings = float(amount) if amount else 0
        except ValueError:
            raise RecipeError(f"{text!r}: put the servings after =, like marry-me-tofu=6") from None
        entries.append({"id": catalog.full_id(name), "servings": servings})
    if not entries:
        raise RecipeError("name at least one recipe")
    return node.run("shop", recipes=catalog.ordered(_main_list()), entries=entries, site=SITE)


def add_reading_tools(server: MCPServer) -> None:
    @server.tool(annotations=READ, structured_output=False)
    async def list_recipes(search: str = "") -> str:
        """The recipes in the main list, in order, with their categories. search matches titles, categories and ingredients."""
        return await _call(_list, search)

    @server.tool(annotations=READ, structured_output=False)
    async def read_recipe(recipe: str, method: str = "", version: str = "", servings: float = 0) -> str:
        """One recipe as a cook reads it: ingredients, equipment, steps and cautions, scaled to servings. method and
        version pick from the ones it lists (stovetop or baked, vegan or gluten-free). 0 servings means as written."""
        return await _call(_read, recipe, method, version, servings)

    @server.tool(annotations=READ, structured_output=False)
    async def recipes_using(have: str) -> str:
        """Recipes that use up what someone has. One thing per line, with an amount if known: "1 cup sour cream"."""
        return await _call(lambda: node.run("have", recipes=catalog.ordered(_main_list()), have=have))

    @server.tool(annotations=READ, structured_output=False)
    async def shopping_list(recipes: list[str]) -> str:
        """One shopping list for several recipes, with matching ingredients added up, and a link that opens it as a
        checklist. Add =servings to scale one: ["kali-mirch-beans", "marry-me-tofu=6"]."""
        return await _call(_shop, recipes)


# --- the household server --------------------------------------------------------

mcp = MCPServer(
    name="recipes",
    instructions=(
        "A household's recipe collection: read recipes, make shopping lists, find what uses up an ingredient, and suggest "
        "recipes or changes. Call get_guide before suggesting, approving or publishing anything, and again when a "
        "guide_version differs from the one you read. Tools act as the person who connected this app. Approving and "
        "publishing are the owner's decisions: do them only when the owner asks for it in this conversation."
    ),
    token_verifier=DotTokenVerifier(),
    auth=AuthSettings(
        issuer_url=AnyHttpUrl(f"{settings.PUBLIC_URL}/o"),
        resource_server_url=AnyHttpUrl(f"{settings.PUBLIC_URL}/mcp"),
        required_scopes=["recipes:read"],
        validate_token_resource=True,
    ),
)
add_reading_tools(mcp)


@mcp.tool(annotations=READ, structured_output=False)
async def get_guide(topic: str = "") -> str:
    """How this collection works and how recipes are written. Topics: basics, adding, approving, format, tools, or a
    tool's name. Read "adding" and "format" before writing a recipe, and "approving" before approving or publishing."""
    return guide.build(await mcp.list_tools(), topic)


@mcp.tool(annotations=READ, structured_output=False)
async def whoami() -> str:
    """Who this app is connected as, whether they're the owner, and what's waiting."""
    version = guide.version(await mcp.list_tools())

    def work() -> dict[str, Any]:
        user = _user(write=False)
        return {
            "name": user.username,
            "owner": user.is_owner,
            "suggestions_waiting": len(catalog.waiting()),
            "guide_version": version,
        }

    return await _call(work)


@mcp.tool(annotations=READ, structured_output=False)
async def get_recipe_json(recipe: str, suggested: bool = False) -> str:
    """A recipe's full source, to edit or to copy the shape of. suggested=true gets the waiting suggestion instead."""

    def work() -> dict[str, Any]:
        _user(write=False)
        if not suggested:
            return _find(recipe)
        s = catalog.waiting_for(catalog.full_id(recipe))
        if not s or not s.recipe:
            raise RecipeError("nothing is waiting for that recipe")
        return s.recipe

    return await _call(work)


def _summary(s: Suggestion) -> dict[str, Any]:
    row = {
        "suggestion": s.pk,
        "recipe": s.recipe_id,
        "title": (s.recipe or {}).get("title"),
        "kind": s.kind,
        "by": s.created_by.username if s.created_by else None,
        "note": s.note,
        "has_new_photo": bool(s.photo_id),
    }
    if s.kind != Suggestion.Kind.REMOVE:
        row["preview"] = builds.preview_url(s)
    return row


def _saved(s: Suggestion) -> dict[str, Any]:
    builds.site.changed()
    result = {"saved": True, **_summary(s)}
    if s.recipe:
        result["book_pages"] = builds.fits_in_book(s.recipe, s.book)
    result["next"] = "The preview page updates in about 20 seconds. The owner decides whether it joins the main list."
    return result


@mcp.tool(annotations=READ, structured_output=False)
async def check_recipe(recipe_json: str) -> str:
    """Checks a recipe without saving it: missing pieces, ingredients never used, portions that don't add up."""

    def work() -> dict[str, Any]:
        _user(write=False)
        problems = catalog.check(_json(recipe_json, "recipe_json", dict))
        return {"ok": not problems, "problems": problems}

    return await _call(work)


@mcp.tool(annotations=WRITE, structured_output=False)
async def save_recipe(recipe_json: str, note: str = "", after: str = "", book_json: str = "") -> str:
    """Suggests a new recipe, or a rewrite of one with the same slug. Give the whole recipe (get_guide "format").
    Saving again updates the same suggestion. note says why, in a few words. after places it behind another recipe in
    the main list and the book; otherwise it goes last in its category. book_json: see get_guide "adding"."""

    def work() -> dict[str, Any]:
        book = _json(book_json, "book_json", dict) if book_json else None
        return _saved(catalog.save(_user(), _json(recipe_json, "recipe_json", dict), note, after, book))

    return await _call(work)


@mcp.tool(annotations=WRITE, structured_output=False)
async def edit_recipe(recipe: str, changes_json: str, note: str = "") -> str:
    """Suggests a small change as a JSON Patch list, on top of the waiting suggestion if there is one:
    [{"op":"replace","path":"/ingredients/2/text","value":"1 cup sour cream"}]. Positions count from 0; get them from
    get_recipe_json. When you change an ingredient's text, change its amount and the steps that name it too."""
    return await _call(lambda: _saved(catalog.edit(_user(), recipe, _json(changes_json, "changes_json", list), note)))


@mcp.tool(annotations=WRITE, structured_output=False, meta={"openai/fileParams": ["photo"]})
async def add_photo(recipe: str, photo: AttachedFile) -> str:
    """Puts a photo the person attached to this chat on a recipe. It joins the recipe's waiting suggestion, or makes one
    for a recipe in the main list, and replaces a photo sent before. If your app can't pass attached files, use photo_link."""

    def work() -> dict[str, Any]:
        user, rid = _user(), catalog.full_id(recipe)
        if not catalog.waiting_for(rid):
            _find(rid)
        s = catalog.set_photo(user, rid, photos.store(photos.fetch(str(photo.get("download_url", "")))))
        builds.site.changed()
        return {"photo_added": True, **_summary(s), "next": "The preview page shows it in about 20 seconds."}

    return await _call(work)


@mcp.tool(annotations=WRITE, structured_output=False)
async def photo_link(recipe: str) -> str:
    """For when add_photo can't be used: a link for the person to open and pick a photo themselves. Give them the whole
    link; don't open it. Works once, for a day. The photo joins the recipe's waiting suggestion, or makes one."""

    def work() -> dict[str, Any]:
        user, rid = _user(), catalog.full_id(recipe)
        if not catalog.waiting_for(rid):
            _find(rid)
        return {"link": household.photo_link(user, rid), "for": rid}

    return await _call(work)


@mcp.tool(annotations=WRITE, structured_output=False)
async def suggest_removal(recipe: str, codes_open: str, note: str = "") -> str:
    """Suggests taking a recipe out. Books already printed keep its QR code, so codes_open names the recipe it opens instead."""

    def work() -> dict[str, Any]:
        return {"saved": True, **_summary(catalog.suggest_removal(_user(), recipe, codes_open, note))}

    return await _call(work)


@mcp.tool(annotations=READ, structured_output=False)
async def list_suggestions() -> str:
    """Suggestions waiting for the owner, with preview links."""

    def work() -> list[dict[str, Any]]:
        _user(write=False)
        return [_summary(s) for s in catalog.waiting()]

    return await _call(work)


@mcp.tool(annotations=READ, structured_output=False)
async def review_suggestion(suggestion: int) -> str:
    """Exactly what a suggestion would change, and the code needed to approve it as it is now."""

    def work() -> dict[str, Any]:
        _user(write=False)
        s = catalog.get_suggestion(suggestion)
        result = {**catalog.review(suggestion), **({"preview": builds.preview_url(s)} if s.recipe else {})}
        if s.recipe and s.status == Suggestion.Status.WAITING:
            pages = builds.fits_in_book(s.recipe, s.book)
            if not pages["fits"] or "notes_leave_out" in pages:
                result["book_check"] = pages
        return result

    return await _call(work)


@mcp.tool(annotations=DECISION, structured_output=False)
async def withdraw_suggestion(suggestion: int) -> str:
    """Takes back a suggestion. You can take back your own; the owner can take back any."""

    def work() -> dict[str, Any]:
        s = catalog.withdraw(_user(), suggestion)
        builds.site.changed()
        return {"withdrawn": s.pk}

    return await _call(work)


# --- the owner's decisions -------------------------------------------------------


@mcp.tool(annotations=DECISION, structured_output=False)
async def approve_suggestion(suggestion: int, code: str) -> str:
    """Owner only. Puts a suggestion in the main list on the household site; the public site waits for publish. Only
    when the owner has asked for this suggestion to be approved. code comes from review_suggestion."""

    def work() -> dict[str, Any]:
        made = catalog.approve(_user(), suggestion, code)
        builds.site.changed()
        return {
            "approved": suggestion,
            "main_list_version": made.pk,
            "what": made.note,
            "public": "not until you publish",
        }

    return await _call(work)


@mcp.tool(annotations=DECISION, structured_output=False)
async def decline_suggestion(suggestion: int, reason: str = "") -> str:
    """Owner only. Turns a suggestion down. The main list stays as it is."""

    def work() -> dict[str, Any]:
        s = catalog.decline(_user(), suggestion, reason)
        builds.site.changed()
        return {"declined": s.pk}

    return await _call(work)


@mcp.tool(annotations=DECISION, structured_output=False)
async def arrange(order: list[str] | None = None, book_title: str = "") -> str:
    """Owner only. Sets the order of the main list and the book (name every recipe once), or the book's title. A
    category appears where its first recipe is. To move a recipe to another category, edit its "group"."""

    def work() -> dict[str, Any]:
        made = catalog.set_book(_user(), book_title, order)
        builds.site.changed()
        return {"main_list_version": made.pk, "what": made.note}

    return await _call(work)


@mcp.tool(annotations=READ, structured_output=False)
async def history(limit: int = 20) -> str:
    """Every version of the main list, newest first, and who did what lately."""

    def work() -> dict[str, Any]:
        _user(write=False)
        n = min(max(limit, 1), 100)
        versions = Snapshot.objects.select_related("created_by").defer("body")[:n]
        return {
            "versions": [
                {"version": v.pk, "what": v.note, "at": v.created_at, "by": v.created_by and v.created_by.username, "published": v.publish_requested_at}
                for v in versions
            ],
            "activity": [
                {"at": e.at, "who": e.user and e.user.username, "did": e.action, "to": e.target, "detail": e.detail}
                for e in Event.objects.select_related("user")[:n]
            ],
        }  # fmt: skip

    return await _call(work)


@mcp.tool(annotations=DECISION, structured_output=False)
async def restore(version: int) -> str:
    """Owner only. Makes the main list what it was at an earlier version (see history). Undo it the same way."""

    def work() -> dict[str, Any]:
        made = catalog.restore(_user(), version)
        builds.site.changed()
        return {"main_list_version": made.pk, "what": made.note, "public": "not until you publish"}

    return await _call(work)


@mcp.tool(annotations=READ, structured_output=False)
async def review_publish() -> str:
    """What's different between the main list and the public site, and the code needed to publish it."""

    def work() -> dict[str, Any]:
        _user(write=False)
        return publish.pending()

    return await _call(work)


@mcp.tool(name="publish", annotations=DECISION, structured_output=False)
async def publish_(code: str) -> str:
    """Owner only. Makes the main list public on GitHub Pages. Only when the owner has seen the changes and asked to
    publish them. code comes from review_publish."""
    return await _call(lambda: publish.publish(_user(), code))


@mcp.tool(annotations=READ, structured_output=False)
async def publish_status() -> str:
    """Whether the public site matches the main list, and how the last publish job went."""

    def work() -> dict[str, Any]:
        _user(write=False)
        return publish.status()

    return await _call(work)


@mcp.tool(annotations=WRITE, structured_output=False)
async def build_book() -> str:
    """Makes the printable PDF of the main list and returns a link to it. Takes about 15 seconds. Letter paper,
    double-sided, flipped on the long edge, at 100% size."""

    def work() -> dict[str, Any]:
        _user(write=False)
        made = builds.build_book()
        ready = publish.live_sha() == made.pop("sha")
        made["codes"] = (
            "All QR codes open the public site"
            if ready
            else "Not published yet, so codes for new recipes won't work until it is"
        )
        return made

    return await _call(work)


@mcp.tool(annotations=READ, structured_output=False)
async def list_members() -> str:
    """Who has an account."""

    def work() -> list[dict[str, Any]]:
        _user(write=False)
        return household.members()

    return await _call(work)


@mcp.tool(annotations=DECISION, structured_output=False)
async def invite_member(existing_name: str = "") -> str:
    """Owner only. A link for someone to make an account, or, with an existing member's name, to set a new password.
    Works once, for a week. Whoever has the link can use it."""
    return await _call(lambda: {"link": household.invite(_user(), existing_name)})


@mcp.tool(annotations=DECISION, structured_output=False)
async def remove_member(name: str) -> str:
    """Owner only. Closes someone's account and signs them out everywhere. Their recipes stay."""

    def work() -> dict[str, Any]:
        household.remove(_user(), name)
        return {"removed": name}

    return await _call(work)


@mcp.tool(annotations=DECISION, structured_output=False)
async def call_tool(name: str, arguments: dict[str, Any] | None = None) -> list[Any]:
    """Runs any tool get_guide lists that your app doesn't show yet, with the same permissions and effects."""
    if name == "call_tool" or name not in {t.name for t in await mcp.list_tools()}:
        raise ToolError(f"no tool named {name!r}; get_guide(topic='tools') lists them")
    try:
        result = await mcp.call_tool(name, arguments or {})
    except ToolError as e:
        raise ToolError(re.sub(r"^(Error executing tool \w+: )+", "", str(e))) from None
    if not isinstance(result, CallToolResult):
        raise ToolError(f"call {name} directly")
    if result.is_error:
        raise ToolError(next((c.text for c in result.content if isinstance(c, TextContent)), "that didn't work"))
    return list(result.content)


# --- the public server -----------------------------------------------------------

public_mcp = MCPServer(
    name="recipes-public",
    instructions="A household's recipes, to read only: find recipes, scale them, and make shopping lists.",
)
add_reading_tools(public_mcp)
