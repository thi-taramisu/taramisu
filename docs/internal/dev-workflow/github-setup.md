# GitHub Repository Guidelines & Configuration

This document outlines the configured governance rules, branch protections, and security guardrails enforced for this
repository. All team members must adhere to these workflows.

---

## 1. Branch Protection (`main`)

The `main` branch serves as the single source of truth and is strictly protected against direct modifications.

* **No Direct Pushes:** Direct commits cannot be pushed to `main`. All changes must go through a Pull Request.
* **Pull Request Requirements:**
  * **Approvals:** At least **1 peer approval** is required before merging.
  * **Latest Push Approval:** Approvals must come from someone other than the author of the most recent reviewable push.
  * **Dismiss Stale Approvals:** Pushing new commits to an open PR automatically dismisses existing approvals to ensure
    newly introduced code is reviewed.
  * **Conversation Resolution:** All review conversations/comments must be resolved before a PR can be merged.
* **Merge Strategy:**
  * Only standard **Merge commits** (`Create a merge commit`) are allowed.
  * *Squash and merge* and *Rebase and merge* are disabled.
* **Safety & Integrity:**
  * **Block Force Pushes:** Force pushes (`git push --force`) are prohibited.
  * **Restrict Deletions:** Deletion of the `main` branch is prevented.
  * **Required Status Checks:** CI Checks must pass successfully prior to merge (CodeQL scanning also active).

---

## 2. Automated Security & Scanning

Automated scanning is enabled to maintain high security standards and prevent secrets or vulnerabilities from reaching production:

* **CodeQL Analysis:**
  * Runs automatically on every PR targeting `main` and on direct updates.
  * Analyzes source code and configurations (TypeScript, Go, and GitHub Actions workflows).
* **Secret Scanning & Push Protection:**
  * GitHub actively scans for leaked secrets, API keys, and credentials.
  * Push protection blocks commits that contain identified secrets before they leave the developer's machine.
* **Dependency Management & Alerts:**
  * **Dependency Graph:** Enabled to track project dependencies.
  * **Dependabot Alerts:** Enabled to notify the team about known vulnerabilities in third-party dependencies, including malware alerts.
  * **Dependabot Security Updates:** Enabled, so a fix for an alert arrives as a PR. See [Dependabot Updates](#4-dependabot-updates).

---

## 3. Branch Hygiene

* **Automatic Branch Cleanup:** Head branches are automatically deleted once a PR is merged into `main`.

---

## 4. Dependabot Updates

Dependabot opens the dependency update PRs. [`.github/dependabot.yml`](../../../.github/dependabot.yml) defines the ecosystems,
schedule, grouping, and limits.

* **Version updates:** Every Monday morning, one run per entry in the file, for example the Go modules or the frontend npm
  packages. Minor and patch releases of an entry arrive as one grouped PR, each major release as its own PR. New `golang` and
  `python` base images also arrive as their own PR, and major versions of `node` and `@types/node` are ignored (see language
  runtimes below). GitHub Actions are pinned to major tags, so all their updates share one PR. Each entry keeps at most three
  version-update PRs open.
* **Security updates:** A fix for a Dependabot alert gets its own PR as soon as one exists, outside the weekly schedule.

### Who reviews and merges

The team that owns the labelled area reviews and merges the PR. Dependabot PRs are never merged automatically; the rules for
`main` in [section 1](#1-branch-protection-main) apply unchanged.

| Label | Updates | Owner |
| --- | --- | --- |
| `backend` | Go modules in `backend/` | Backend |
| `frontend` | npm packages in `frontend/` | Frontend |
| `documentation` | npm packages in `docs/docusaurus/` | Documentation |
| `infrastructure` | Dockerfile base images and Compose images in `deploy/` | Deployment; IAM for the Authentik image |
| `CI/CD` | GitHub Actions | CI/CD |

### Review rules

* **Grouped minor and patch updates:** Read the release notes linked in the PR and merge when the required checks pass.
* **Major updates:** Read the migration notes first. If the update is not wanted yet, close the PR with a comment such as
  `@dependabot ignore this major version`, so it is not reopened every week.
* **Fixes on a Dependabot branch:** Use `@dependabot rebase` or `@dependabot recreate` for conflicts. After a manual push, for
  example to regenerate `backend/openapi.json`, Dependabot stops rebasing the PR, and someone other than the pusher must approve.
* **Versions Dependabot does not see:** It only edits manifests, lockfiles, Dockerfiles, Compose files, and `uses:` lines. Update
  copies of the same version in the same PR: image tags and tool versions in `.github/workflows/`, image tags in the `deploy/`
  test scripts, the `.nvmrc` files, and version numbers in READMEs.
* **Language runtimes:** CI tests with the Go version from `backend/go.mod` and the Node.js version from the `.nvmrc` files,
  while the images build with the tag in the Dockerfile. Keep both on the same release: merge a `golang` image update together
  with the `go` line in `go.mod`. A Go module update can also raise that line above the `golang` image; the image build then
  fails until the image is updated. A new Node.js major is raised by hand, together with the `node` image tags, the `.nvmrc`
  files, `@types/node`, and the `engines` field in `docs/docusaurus/package.json`.
* **Stateful services:** CI starts PostgreSQL, Authentik, and SeaweedFS on empty volumes, so it does not test an upgrade of
  existing data. Read the upgrade notes before merging such an update. PostgreSQL major versions are excluded in
  `dependabot.yml`, because a new major version cannot start on an existing data volume.

Workflows started by a Dependabot PR get a read-only `GITHUB_TOKEN` and no GitHub Actions secrets. The build, lint, and
documentation workflows need neither, so they run on these PRs like on any other.
