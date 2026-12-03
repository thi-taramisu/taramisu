"""Run the project-list smoke test against the local stack or an HTTPS origin."""

import os
import subprocess
import sys
from http.client import HTTPException
from pathlib import Path
from urllib.parse import urlsplit

from stack_test import ENV_FILE, oidc_pkce_login, read_env


def local_token():
    if not ENV_FILE.is_file():
        sys.exit("Start the local stack with make -C deploy up, or supply API_TOKEN.")
    config = read_env(ENV_FILE)
    if not config.get("DEV_PASSWORD"):
        sys.exit("Local dev login requires DEV_PASSWORD in iam/.env.")
    try:
        return oidc_pkce_login(
            "http://localhost", config.get("OIDC_CLIENT_ID") or "taramisu",
            "dev", config["DEV_PASSWORD"], "http://localhost/auth/callback",
        )
    except OSError as error:
        sys.exit(f"Local dev login failed ({type(error).__name__}). Check the proxy and Authentik.")
    except (ValueError, KeyError, RuntimeError, HTTPException):
        sys.exit("Authentik could not complete local dev login. Check the dev account or supply API_TOKEN.")


def main():
    origin = (os.environ.get("BASE_URL") or "http://localhost").removesuffix("/")
    url = urlsplit(origin)
    if (
        url.scheme not in ("http", "https") or not url.hostname or url.username is not None
        or url.path or url.query or url.fragment
    ):
        sys.exit("Set BASE_URL to an HTTP or HTTPS origin without credentials or a path.")
    loopback = url.hostname in ("localhost", "127.0.0.1", "::1")
    if not loopback and url.scheme != "https":
        sys.exit("Use HTTPS for remote origins.")
    token = os.environ.get("API_TOKEN")
    if not token:
        if origin not in ("http://localhost", "http://localhost:80"):
            sys.exit("Set API_TOKEN for this origin. Automatic dev login uses http://localhost.")
        token = local_token()
    print(f"Testing {origin}/api/v1/projects", flush=True)
    compose_file = Path(__file__).with_name("compose.loadtest.yaml")
    command = ["docker", "compose", "-f", str(compose_file), "run", "--rm", "-T", "k6"]
    env = os.environ | {
        "BASE_URL": origin,
        "API_TOKEN": token,
        "K6_NETWORK_MODE": "host" if loopback else "bridge",
    }
    with Path(__file__).with_name("loadtest").joinpath("projects.js").open("rb") as script:
        return subprocess.run(command, stdin=script, env=env).returncode


if __name__ == "__main__":
    sys.exit(main())
