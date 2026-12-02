"""Obtain a short-lived access token for the localhost smoke test."""

import sys

from stack_test import ENV_FILE, oidc_pkce_login, read_env


def main():
    if not ENV_FILE.is_file():
        sys.exit("Start the local stack with make -C deploy up, or supply API_TOKEN.")
    try:
        config = read_env(ENV_FILE)
        token = oidc_pkce_login(
            "http://localhost", config.get("OIDC_CLIENT_ID") or "taramisu",
            "dev", config["DEV_PASSWORD"], "http://localhost/auth/callback",
        )
    except (OSError, ValueError, KeyError, RuntimeError):
        sys.exit("Local dev login failed. Check the stack and iam/.env, or supply API_TOKEN.")
    print(token)


if __name__ == "__main__":
    main()
