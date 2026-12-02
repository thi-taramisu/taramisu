COMPOSE = docker compose --env-file ../iam/.env $(if $(wildcard ../storage/.env),--env-file ../storage/.env) -f compose.yaml -f compose.dev.yaml

.DEFAULT_GOAL := up
.PHONY: init up down reset db pgadmin migrate migrate-diff migrate-validate test test-stack test-storage check-networks
init:
	./dev.sh --init
up:
	./dev.sh
down:
	$(COMPOSE) --profile tools down
reset:
	$(COMPOSE) --profile tools down -v
db: init
	$(COMPOSE) up -d --wait db
pgadmin: init
	$(COMPOSE) up -d pgadmin
migrate: init
	$(COMPOSE) run --rm migrate
migrate-diff: init
	$(COMPOSE) up -d --wait dev-db
	$(COMPOSE) run --rm migrate migrate diff "$(name)" --env local
migrate-validate: init
	$(COMPOSE) run --rm --no-deps migrate migrate validate --dir file://db/migrations
test:
	sh dev_test.sh
	python3 ../proxy/sentry_config_test.py
test-storage:
	python3 ../storage/integration_test.py
test-stack:
	python3 stack_test.py
check-networks:
	./check-networks.sh

.PHONY: loadtest
loadtest:
	@set -e; export BASE_URL="$${BASE_URL:-http://localhost}"; \
	if [ -z "$$API_TOKEN" ]; then \
		[ "$$BASE_URL" = http://localhost ] || { echo "Set API_TOKEN for this origin." >&2; exit 1; }; \
		API_TOKEN=$$(python3 loadtest_local_token.py); export API_TOKEN; \
	fi; \
	docker run --rm -i --network host -e BASE_URL -e API_TOKEN grafana/k6:2.4.0 run - < loadtest/projects.js
