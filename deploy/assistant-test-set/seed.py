"""Loads the projects of the assistant test set into the running local stack.

The files in projects/ are import documents (docs/internal/dev-workflow/project-export.md). The import makes the
caller the Owner, so two users import them:

- dev, the test user who asks the assistant, owns "Headlamp ECU" and "Headlamp ECU v2".
- akadmin owns "Headlamp ECU v3". The test user has no role there, so it is the project the assistant must not show.

A project that its owner already owns under the same name stays as it is, so a second run changes nothing.
--replace deletes it and imports the file again; use it after changing a file. A project of the same name that
someone else shared with the user is not part of the test set and stays untouched.

Needs the running stack (make -C deploy up); the passwords come from iam/.env.
Usage: seed.py [--replace]
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys
import time
from typing import Any
import urllib.error
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import stack_test  # noqa: E402  (login and HTTP helpers of the stack tests)

PROJECTS_DIR = Path(__file__).resolve().parent / "projects"

TEST_USER = "dev"
# User → variable in iam/.env that holds the password.
PASSWORD_VARS = {"dev": "DEV_PASSWORD", "akadmin": "AUTHENTIK_BOOTSTRAP_PASSWORD"}
# File → user who imports it and becomes its Owner.
OWNERS = {
    "headlamp-ecu.json": "dev",
    "headlamp-ecu-v2.json": "dev",
    "headlamp-ecu-v3.json": "akadmin",
}


class Stack:
    """Signs the users of iam/.env in to the local stack and calls the API as them."""

    def __init__(self) -> None:
        self.env = stack_test.read_env(stack_test.ENV_FILE)
        # Like stack_test.py: the shell environment wins over iam/.env.
        self.base_url = (os.environ.get("APP_URL") or self.env.get("APP_URL") or "http://localhost").rstrip("/")
        self.client_id = os.environ.get("OIDC_CLIENT_ID") or self.env.get("OIDC_CLIENT_ID") or "taramisu"
        self.tokens: dict[str, str] = {}

    def token(self, user: str) -> str:
        """Returns an access token that stays valid for a slow request; a token lasts ten minutes."""
        token = self.tokens.get(user)
        if token is None or stack_test.decode_jwt(token)[1].get("exp", 0) - time.time() < 180:
            password = self.env.get(PASSWORD_VARS[user], "")
            if not password:
                raise SystemExit(f"{PASSWORD_VARS[user]} is not set in {stack_test.ENV_FILE}. Run make -C deploy up first.")
            try:
                self.tokens[user] = stack_test.oidc_pkce_login(
                    self.base_url, self.client_id, user, password, f"{self.base_url}/auth/callback"
                )
            except (RuntimeError, urllib.error.URLError) as e:
                raise SystemExit(f"Login as '{user}' failed: {e}") from e
        return self.tokens[user]

    def send(
        self, user: str, method: str, path: str, body: Any = None, headers: dict[str, str] | None = None, timeout: float = 60
    ) -> tuple[int, Any, Any]:
        """Calls the API as the user; returns the status, the decoded body and the response headers, also for an error status."""
        req = urllib.request.Request(
            self.base_url + path,
            data=None if body is None else json.dumps(body).encode("utf-8"),
            headers={"Authorization": f"Bearer {self.token(user)}", "Content-Type": "application/json", **(headers or {})},
            method=method,
        )
        try:
            with stack_test.HTTP_OPENER.open(req, timeout=timeout) as resp:
                return resp.status, stack_test.decode_body(resp.read().decode("utf-8")), resp.headers
        except urllib.error.HTTPError as e:
            return e.code, stack_test.decode_body(e.read().decode("utf-8", errors="replace")), e.headers

    def call(self, user: str, method: str, path: str, **kwargs: Any) -> tuple[int, Any]:
        """Like send(), without the response headers."""
        status, body, _ = self.send(user, method, path, **kwargs)
        return status, body

    def expect(self, status: int, user: str, method: str, path: str, **kwargs: Any) -> Any:
        """Like call(), but ends the run when the API answers with another status."""
        got, body = self.call(user, method, path, **kwargs)
        if got != status:
            raise SystemExit(f"{method} {path} as '{user}': expected {status}, got {got}: {body}")
        return body


def owned(stack: Stack, owner: str, name: str) -> list[dict[str, Any]]:
    """Returns the projects with this name that the user owns.

    The project list also has the projects that others shared with the user; "role" is the user's role in a project.
    """
    projects = stack.expect(200, owner, "GET", "/api/v1/projects") or []
    return [p for p in projects if p["name"] == name and p["role"] == "OWNER"]


def seed(stack: Stack, replace: bool) -> dict[str, str]:
    """Imports the missing projects; returns the ID of every project of the test set by file name."""
    ids: dict[str, str] = {}
    for file, owner in OWNERS.items():
        document = json.loads((PROJECTS_DIR / file).read_text(encoding="utf-8"))
        name = document["project"]["name"]
        existing = owned(stack, owner, name)
        if existing and not replace:
            ids[file] = existing[0]["id"]
            print(f"exists    {name} ({ids[file]}, Owner {owner})")
            continue
        for project in existing:
            stack.expect(
                204, owner, "DELETE", f"/api/v1/projects/{project['id']}", headers={"If-Match": f'"{project["version"]}"'}
            )
        ids[file] = stack.expect(201, owner, "POST", "/api/v1/projects/import", body=document)["id"]
        print(f"{'replaced' if existing else 'imported'}  {name} ({ids[file]}, Owner {owner})")
    return ids


def check_access(stack: Stack, ids: dict[str, str]) -> None:
    """Ends the run unless the test user reads exactly the projects it owns."""
    for file, owner in OWNERS.items():
        want = 200 if owner == TEST_USER else 404
        stack.expect(want, TEST_USER, "GET", f"/api/v1/projects/{ids[file]}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Load the assistant test set into the running local stack.")
    parser.add_argument("--replace", action="store_true", help="delete projects of the test set that exist and import them again")
    args = parser.parse_args()

    stack = Stack()
    if not stack_test.proxy_ready(stack.base_url, attempts=1, delay=0):
        raise SystemExit(f"Stack is not ready at {stack.base_url}/health/ready. Start it with make -C deploy up.")
    ids = seed(stack, args.replace)
    check_access(stack, ids)
    print(f"'{TEST_USER}' reads its own projects and gets 404 for the others.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
