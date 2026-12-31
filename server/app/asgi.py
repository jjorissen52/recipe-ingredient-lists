"""One process: the built site and draft book, the MCP servers, and Django for everything else.

MCP clients post to exactly /mcp, which a Starlette Mount wouldn't match, so
requests are sent on by hand. The MCP session managers have to be started here,
because a mounted app's own startup never runs.
"""

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import unquote

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "app.settings")
django_app = get_asgi_application()

from django.conf import settings  # noqa: E402
from mcp.server.transport_security import TransportSecuritySettings  # noqa: E402
from starlette.applications import Starlette  # noqa: E402
from starlette.responses import FileResponse, PlainTextResponse, RedirectResponse, Response  # noqa: E402
from starlette.routing import Mount  # noqa: E402
from starlette.types import Receive, Scope, Send  # noqa: E402

from core.mcp.server import mcp, public_mcp  # noqa: E402
from core.services import builds  # noqa: E402


def _http(server, path: str):
    return server.streamable_http_app(
        streamable_http_path=path,
        stateless_http=True,
        json_response=True,
        # These checks see our own proxy, not the client. The sign-in is what protects /mcp.
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )


mcp_app, public_app = _http(mcp, "/mcp"), _http(public_mcp, "/mcp/public")


def site_file(path: str) -> Response:
    """Files of the latest build, found the way GitHub Pages finds them: /list/recipe is list/recipe.html."""
    if builds.site.root is None:
        return PlainTextResponse("Still starting", status_code=503)  # nginx shows its own copy meanwhile
    part, base = ("site", settings.SITE_PATH) if path.startswith(settings.SITE_PATH) else ("book", "/book")
    root = builds.site.root / part
    rest = unquote(path)[len(base) :]
    if not rest:
        return RedirectResponse(f"{base}/")
    wanted = Path(os.path.normpath(root / rest.lstrip("/")))
    if wanted == root or root in wanted.parents:
        for file in (wanted, Path(f"{wanted}.html"), wanted / "index.html"):
            if file.is_file():
                fixed = "/_app/immutable/" in path
                return FileResponse(
                    file, headers={"Cache-Control": "public, max-age=31536000, immutable" if fixed else "no-cache"}
                )
    return (
        FileResponse(root / "404.html", status_code=404)
        if (root / "404.html").exists()
        else PlainTextResponse("Not found", 404)
    )


async def dispatch(scope: Scope, receive: Receive, send: Send) -> None:
    path = scope.get("path", "")
    if path == "/mcp/public":
        await public_app(scope, receive, send)
    elif path == "/mcp":
        await mcp_app(scope, receive, send)
    elif any(path == p or path.startswith(f"{p}/") for p in (settings.SITE_PATH, "/book")):
        response = site_file(path) if scope.get("method") in ("GET", "HEAD") else PlainTextResponse("Not allowed", 405)
        await response(scope, receive, send)
    else:
        await django_app(scope, receive, send)


@asynccontextmanager
async def lifespan(_app: Starlette) -> AsyncIterator[None]:
    builds.site.start()
    async with mcp.session_manager.run(), public_mcp.session_manager.run():
        yield


application = Starlette(routes=[Mount("/", app=dispatch)], lifespan=lifespan)
