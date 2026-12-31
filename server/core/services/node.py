"""Runs the recipe project's own checks and math."""

import json
import subprocess
from typing import Any

from django.conf import settings

from core.services.errors import RecipeError


def run(command: str, **data: Any) -> dict[str, Any]:
    done = subprocess.run(
        ["node", str(settings.REPO_DIR / "recipes/tools/cli.mjs")],
        input=json.dumps({"command": command, **data}),
        capture_output=True,
        text=True,
        timeout=30,
    )
    if done.returncode or not done.stdout:
        raise RuntimeError(f"recipe tools failed: {done.stderr[-1000:]}")
    result = json.loads(done.stdout)
    if "error" in result:
        raise RecipeError(result["error"])
    return result
