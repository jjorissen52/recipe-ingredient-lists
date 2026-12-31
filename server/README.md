# Recipe server

Runs at https://recipes.mtb-crew.com. It holds the household's recipes, takes suggestions from chat apps over MCP, and publishes to GitHub Pages when the owner says so.

- **Connect a chat app:** add `https://recipes.mtb-crew.com/mcp` as a custom connector and sign in. `https://recipes.mtb-crew.com/mcp/public` needs no sign-in and can only read the main list.
- **Suggest, approve, publish:** anyone in the household can suggest. A suggestion gets a preview page and changes nothing else. The owner approves it into the main list, then publishes the main list. Approving and publishing each need a code that comes from reviewing exactly what will change.
- **Undo:** every version of the main list is kept. `restore` goes back to one.

## How publishing works

The server can't change this repository. Its GitHub token can only start and manage jobs, and one that can change files is refused. Publishing starts `.github/workflows/deploy.yml` with the sha256 of the approved recipes. The job downloads them from `/published/<sha>.json`, checks the sha256, builds and deploys.

The public site carries a full copy of its own recipes at `/recipe-ingredient-lists/snapshot/snapshot.json`. Pushing code to `master` rebuilds with that copy, so it never undoes a recipe change, and the recipes outlive this server.

## Working on it

```bash
cd server
uv sync
mkdir -p .data && uv run python manage.py migrate
RECIPES_OWNER_SETUP_TOKEN=setup uv run uvicorn app.asgi:application --port 8000
```

Then open http://localhost:8000/accounts/join/setup/ to make the owner. `frontend/` and `book/` need `npm ci` first. Tests: `uv run pytest`.

- `core/services/catalog.py`: suggestions, approvals, history. `builds.py`: the site and book. `publish.py`: GitHub.
- `core/mcp/`: the tools and the guide that chat apps read.
- Checks and math are the site's own, through `recipes/tools/cli.mjs`.
