COMPOSE = docker compose --env-file ../iam/.env $(if $(wildcard ../storage/.env),--env-file ../storage/.env) -f compose.yaml -f compose.dev.yaml

.DEFAULT_GOAL := up
.PHONY: init up down reset db backup pgadmin migrate migrate-diff migrate-validate test test-stack test-storage check-networks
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
backup:
	@test -f ../iam/.env || { echo 'iam/.env is missing; run make -C deploy up first' >&2; exit 1; }
	@mkdir -p -m 700 ../backups
	@export BACKUP_UID=$$(id -u) BACKUP_GID=$$(id -g); \
	compose="docker compose --env-file ../iam/.env -f compose.yaml -f compose.dev.yaml"; \
	$$compose run --rm -T db-backup && $$compose run --rm -T authentik-db-backup
backup:
	@test -f ../iam/.env || { echo 'iam/.env is missing; run make -C deploy up first' >&2; exit 1; }
	@mkdir -p -m 700 ../backups
	@export BACKUP_UID=$$(id -u) BACKUP_GID=$$(id -g); \
	compose="docker compose --env-file ../iam/.env -f compose.yaml -f compose.dev.yaml"; \
	$$compose run --rm -T db-backup && $$compose run --rm -T authentik-db-backup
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
	@python3 run_loadtest.py
