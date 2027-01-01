# Local Authentik

Authentik is part of the `taramisu` Compose project, configured in
[`deploy/compose.iam.yaml`](../deploy/compose.iam.yaml). Its blueprints and branding stay in this directory.
[`deploy/dev.sh`](../deploy/dev.sh) starts and provisions it before starting the API.
See the [deployment README](../deploy/README.md) for startup, migration, networking, and data volumes.

From the repository root:

```sh
make -C deploy up
docker compose --env-file iam/.env -f deploy/compose.yaml logs authentik-server authentik-worker
```

Startup generates secrets in ignored `iam/.env` on first run. `make -C deploy init` does this without starting containers.
Docker must be running to check for existing data. If the database already exists but `.env` is missing, restore the matching file;
startup will not generate replacement secrets for an existing database.
If copying [`.env.example`](.env.example) manually, fill all five blank values (`openssl rand -hex 32` for each).
Older `.env` files without `AUTHENTIK_API_TOKEN` get a generated token on the next startup; other values are not changed.
Keep `.env` with the database volumes; `make -C deploy down` preserves both.

- Admin UI: <http://localhost/auth/if/admin/>, user `akadmin`, password `AUTHENTIK_BOOTSTRAP_PASSWORD`.
- Application: <http://localhost>, user `dev`, password `DEV_PASSWORD`.

Authentik runs under `/auth/` behind the NGINX reverse proxy (`AUTHENTIK_WEB__PATH=/auth/`).
The `Taramisu` OAuth2 provider is configured as a public client (`Authorization Code + PKCE`) issuing JWT access tokens with `sub=hashed_user_id`,
`name`, and `email` claims. The Go backend validates incoming `Bearer` JWTs statelessly against Authentik's JWKS endpoint over the internal
Docker network without holding any session state or client secret.

Use `APP_URL=http://localhost` in `iam/.env` for the Compose stack. After changing it, run `make -C deploy up`
to update both the OIDC issuer and the Authentik callback URL. Preserve all existing secrets.

Passwords are in `iam/.env`. Startup reapplies the blueprints; the admin bootstrap
password only takes effect on a fresh database.
Provisioning failures are saved to ignored `iam/.blueprint.log`, which may contain secrets.

The Authentik server is reachable by NGINX over `taramisu-proxy` and by the backend API over `auth`.
The Authentik database and worker use the separate `iam` network.

## Project roles: groups and API access

Project roles are specified in the [project roles document](../docs/internal/architecture/iam/project-roles.md).
The `taramisu.yaml` blueprint provides two things for them:

- **Group claim:** the scope mapping `Taramisu: assignable groups` adds `taramisu_groups` (UUIDs of the user's groups with the
  attribute `taramisu_assignable: true`) to the token. To make a group assignable to projects, open **Directory → Groups**, edit
  the group, and set `taramisu_assignable: true` under **Attributes**. Only direct memberships count. Membership changes apply
  with the next access token (at most 10 minutes).
- **Directory access for the API:** the service account `taramisu-api` with the role `taramisu-directory-reader` (view users
  and groups only) and the API token `AUTHENTIK_API_TOKEN` from `iam/.env`. The API uses it to find members by email, to
  show member and group names, and to remove accounts and groups deleted in Authentik.

## Registration and approval

Use **Sign up** on the login screen to register. Accounts remain inactive until an
administrator enables **Active** under **Directory → Users** in Authentik.
Approved users can sign in at <http://localhost> (or <http://localhost/auth/if/flow/default-authentication-flow/>).

See the [internal registration flow guide](../docs/internal/architecture/iam/registration-flow.md)
for validation, approval, and tests.
To remove a person, follow [removing a person](../docs/internal/architecture/iam/account-removal.md): delete their
account in Authentik, and Taramisu removes their project roles within about two hours.

## Login theme

The login and enrollment screens use the frontend’s Neutral palette in light and dark mode.
The frontend and Authentik share a browser origin through the Compose proxy. The flow template loads
the frontend’s shared palette and font stylesheet and the same preference initializer as the app. An open login tab
picks up preference changes made in another tab. A fresh browser uses light Neutral.

Edit shared colours and radius in `frontend/src/styles/themes/` and Authentik control styles in
`iam/blueprints/branding.yaml`. Rebuild the frontend to publish palette changes at `/theme.css`.
Keep the [wordmark mask](../frontend/public/taramisu.svg) in sync with [Logo.tsx](../frontend/src/components/layout/Logo.tsx).
Apply blueprint changes with the usual Compose startup. If the shared stylesheet is unavailable,
login controls fall back to browser system colours.

After an Authentik upgrade, verify the flow template, shadow parts and form controls against a provisioned
stack. From `frontend/`, install the test browsers with `npx playwright install chromium firefox`,
then run `AUTHENTIK_THEME_TEST_URL=http://localhost npm run test:e2e -- e2e/authentik-theme.spec.ts`.

All tabs of a browser share one login, which ends with the browser like Authentik's session. Authentik ends a login
when a replaced refresh token is used again, so the tabs renew it one at a time. `e2e/shared-login.spec.ts` checks
this against the stack; CI runs it in the stack job. Locally, from `frontend/`, set `DEV_PASSWORD` from `iam/.env` and
run `AUTHENTIK_THEME_TEST_URL=http://localhost npm run test:e2e -- e2e/shared-login.spec.ts --project=chromium`.

## Login and registration language

Choose **English** or **Deutsch** in Taramisu before signing in. Each authorization
request sends the current selection as OIDC `ui_locales`; Authentik sets its language
cookie and carries the choice into registration. A new sign-in request overrides
an earlier IAM language choice. Direct flow visits use Authentik's language cookie
or browser language; custom content falls back to English for languages other than German.

The enrollment blueprint routes German requests to `default-authentication-de`
and `taramisu-enrollment-de`. These flows provide translated titles and prompt labels
while sharing password, MFA, account creation, and identifier-validation rules with
the English flows. Account approval remains mandatory in both languages.

The provider and default brand leave their fixed authentication flow unset so
Authentik can select a flow before rendering. Authentication flows are evaluated in
slug order: `default-authentication-de` requires German and precedes the unrestricted
`default-authentication-flow` English fallback. This avoids briefly showing an English
heading before German login. The German flow is identified by its stable name in the
blueprint so reapplying it renames an existing flow in place.

Start sign-in from Taramisu or `/auth/flows/-/default/authentication/`. A direct visit
to the German-specific flow requires a German language cookie or browser preference;
its language policy rejects other languages. Existing redirects still support German
visits to the old English entry point and language changes during registration.

Authentik 2026.8.3's in-flow locale selector changes frontend text without reloading
custom server-provided labels. Branding hides it to avoid a mixed-language form;
return to Taramisu and select the language there before starting a new sign-in.

After applying the blueprints, run the live regressions described in the
[registration flow guide](../docs/internal/architecture/iam/registration-flow.md).
They cover both languages, including stale language cookies, registration labels,
custom validation and confirmation. Existing security regressions cover approval,
identifier collisions, profile changes, and PKCE.

The redundant “Log in to continue to Taramisu” subtitle is hidden with branding CSS;
the translated flow heading identifies the application. This selector targets the
identification stage's introductory paragraph; check it when upgrading Authentik.

Authentik's own German catalogue still has some English accessibility labels and
formal wording on the password screen. We leave that catalogue unchanged. Native
required-field and email-format validation follows the browser's UI language;
custom registration validation follows the language selected in Taramisu.

Sign-out uses Authentik's standard logout flow (`default-invalidation-flow`): it ends the
Authentik session as well, so signing in again asks for the password; an Authentik admin
session in the same browser ends with it. It returns directly to
`${APP_URL}/signed-out`, avoiding a separate confirmation screen. The provider registers
that URL and the Vite development URL (`http://localhost:5173/signed-out`) as strict
post-logout redirects. Reapply startup configuration after changing `APP_URL`; a custom
`VITE_OIDC_POST_LOGOUT_REDIRECT_URI` must also be registered in the provider.
