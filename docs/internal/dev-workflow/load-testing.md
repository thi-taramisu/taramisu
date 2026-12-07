# Smoke-test authenticated project listing

Start the [local stack](../../../deploy/README.md) once with `make -C deploy up`. With it running, use this command from the repository root:

```sh
make -C deploy loadtest
```

The Python 3 runner signs in as the provisioned local `dev` user with the password in `iam/.env`.
Docker downloads the pinned Grafana k6 image on first use. For localhost on Docker Desktop 4.34 or later, enable host networking
so k6 can reach the proxy at `http://localhost`. Linux Docker Engine supports this directly. Remote HTTPS runs use the default Docker network.

Two virtual users each call `GET /api/v1/projects` through the proxy and pause one second between requests for 15 seconds.
An empty JSON array is a valid result. The target succeeds when every response is HTTP 200 with a JSON array, p95 is below 500 ms,
and fewer than 1% of requests have an unexpected status. k6 prints the results and exits unsuccessfully if a threshold fails.

## Another origin or account

Export `BASE_URL` and a fresh `API_TOKEN` issued by that environment. For production, use its HTTPS origin and a test account.
In Bash, enter the bearer access token from an authenticated API request without the `Bearer` prefix when prompted:

```bash
(
  export BASE_URL=https://your-taramisu.example
  read -rsp 'Access token: ' API_TOKEN && echo
  export API_TOKEN
  make -C deploy loadtest
)
```

If responses fail, check the selected origin and refresh the token. Requests time out after five seconds.

## Local result

On December 2, 2026, k6 2.4.0 completed 30 requests through the local Docker proxy. All returned a project list.
The HTTP failure rate was 0% and p95 was 30.92 ms. Running the same target with `API_TOKEN=invalid` failed as expected.
