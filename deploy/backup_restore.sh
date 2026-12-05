#!/bin/sh

# Backup script for taramisu-db
# Runs as a one-shot container (compose service db-backup, profile tools)
# Flow:
#   1. Dump the database into a temporary folder
#   2. Check that the dump is readable
#   3. Optional (VERIFY_RESTORE=true): restore it into a scratch database and compare
#   4. Encrypt the dump with a public key (TARAMISU_BACKUP_PUBLIC_KEYS) and delete the plaintext
#   5. Write a checksum of the stored file and publish the folder atomically
#   6. Retention: keep only the newest BACKUP_KEEP backups of this database
# Exit code 0 = backup exists (verified if VERIFY_RESTORE=true)
# Anything else = abort, no half-finished folder is left behind
#
# Decrypt on a machine that has the PRIVATE key, never on the server:
#   age -d -i taramisu-backup.key -o taramisu.dump taramisu.dump.age

set -eu

: "${DB_HOST:?DB_HOST is required}"
: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
DB_PORT="${DB_PORT:-5432}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
BACKUP_KEEP="${BACKUP_KEEP:-7}" # number of backups to keep per database
BACKUP_ENCRYPT="${BACKUP_ENCRYPT:-true}" # false = store the dump unencrypted (local development only)
TARAMISU_BACKUP_PUBLIC_KEYS="${TARAMISU_BACKUP_PUBLIC_KEYS:-}"  # public keys (age1...), comma separated, one per person; private keys must never be on the server
VERIFY_RESTORE="${VERIFY_RESTORE:-false}" # true = restore into a scratch database and compare
VERIFY_DB="${POSTGRES_DB}_verify"

export PGPASSWORD="$POSTGRES_PASSWORD" PGHOST="$DB_HOST" PGPORT="$DB_PORT" PGUSER="$POSTGRES_USER" PGOPTIONS="-c client_min_messages=warning"

# Copy must not be the original
if [ "$VERIFY_DB" = "$POSTGRES_DB" ]; then
  echo "refusing to run: verify database equals original" >&2
  exit 1
fi

# A wrong value here could delete all backups, so check it before anything else
case "$BACKUP_KEEP" in
  ''|*[!0-9]*|0*)
    echo "refusing to run: BACKUP_KEEP must be a positive number without leading zero" >&2
    exit 1 ;;
esac

AGE_ARGS="" # becomes "-r <key> -r <key> ..." with one entry per public key
if [ "$BACKUP_ENCRYPT" = "true" ]; then
  [ -n "$TARAMISU_BACKUP_PUBLIC_KEYS" ] || {
    echo "refusing to run: TARAMISU_BACKUP_PUBLIC_KEYS (public keys, age1..., comma separated) is required when BACKUP_ENCRYPT=true" >&2
    exit 1
  }
  set -f # a malformed key must not be expanded as a file pattern
  for key in $(printf '%s' "$TARAMISU_BACKUP_PUBLIC_KEYS" | tr ',' ' '); do
    case "$key" in
      AGE-SECRET-KEY-*)
        echo "refusing to run: TARAMISU_BACKUP_PUBLIC_KEYS holds a PRIVATE key, use public keys (age1...)" >&2
        exit 1 ;;
      age1*[!0-9a-z]*|age1)
        echo "refusing to run: TARAMISU_BACKUP_PUBLIC_KEYS contains an invalid public key" >&2
        exit 1 ;;
      age1*) AGE_ARGS="$AGE_ARGS -r $key" ;;
      *)
        echo "refusing to run: TARAMISU_BACKUP_PUBLIC_KEYS contains an entry that is not a public key (age1...)" >&2
        exit 1 ;;
    esac
  done
  set +f
  command -v age >/dev/null 2>&1 || { echo "refusing to run: age is not installed in this image" >&2; exit 1; }
elif [ "$BACKUP_ENCRYPT" != "false" ]; then
  echo "refusing to run: BACKUP_ENCRYPT must be true or false" >&2
  exit 1
fi

umask 077 # owner-only permissions

TS="$(date -u +%Y-%m-%d-%H-%M-%S)"
FINAL_DIR="$BACKUP_DIR/${TS}_${POSTGRES_DB}"
TMP_DIR="$BACKUP_DIR/.tmp_${TS}_${POSTGRES_DB}"
DUMP="${POSTGRES_DB}.dump"

cleanup() {
  # remove half-finished backup folder (also removes the plaintext dump) and the scratch database
  rm -rf "$TMP_DIR" 2>/dev/null || true
  if [ "$VERIFY_RESTORE" = "true" ]; then
    psql -d postgres -qc "DROP DATABASE IF EXISTS \"$VERIFY_DB\"" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

mkdir -p "$TMP_DIR"

# 1. Dump the DB
echo "[backup:$POSTGRES_DB] dumping ..."
pg_dump -Fc -d "$POSTGRES_DB" -f "$TMP_DIR/$DUMP"

# 2. The file must be readable
pg_restore --list "$TMP_DIR/$DUMP" >/dev/null

# 3. Restore into a copy and compare (needs the plaintext dump, so it runs before encryption)
if [ "$VERIFY_RESTORE" = "true" ]; then
  echo "[verify:$POSTGRES_DB] restoring into scratch database $VERIFY_DB ..."
  psql -d postgres -qc "DROP DATABASE IF EXISTS \"$VERIFY_DB\""
  psql -d postgres -qc "CREATE DATABASE \"$VERIFY_DB\""
  pg_restore --no-owner -d "$VERIFY_DB" "$TMP_DIR/$DUMP"

  COUNT_SQL="SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'"
  ORIG="$(psql -d "$POSTGRES_DB" -tAc "$COUNT_SQL")"
  COPY="$(psql -d "$VERIFY_DB" -tAc "$COUNT_SQL")"
  if [ "$ORIG" != "$COPY" ]; then
    echo "[verify:$POSTGRES_DB] FAILED: tables original=$ORIG copy=$COPY" >&2
    exit 1
  fi
  echo "[verify:$POSTGRES_DB] OK: $ORIG ($POSTGRES_DB) = $COPY ($VERIFY_DB)"
else
  echo "[verify:$POSTGRES_DB] skipped (VERIFY_RESTORE=false)"
fi

# 4. Encrypt with the public key and delete the plaintext
STORED="$DUMP"
if [ "$BACKUP_ENCRYPT" = "true" ]; then
  echo "[encrypt:$POSTGRES_DB] encrypting with the public key ..."
  # $AGE_ARGS is intentionally unquoted: it must split into separate -r options
  age $AGE_ARGS -o "$TMP_DIR/$DUMP.age" "$TMP_DIR/$DUMP"
  if [ ! -s "$TMP_DIR/$DUMP.age" ] || ! head -n 1 "$TMP_DIR/$DUMP.age" | grep -q '^age-encryption.org/v1$'; then
    echo "[encrypt:$POSTGRES_DB] FAILED: output is not an age file" >&2
    exit 1
  fi
  rm -f "$TMP_DIR/$DUMP"
  STORED="$DUMP.age"
else
  echo "[encrypt:$POSTGRES_DB] WARNING: BACKUP_ENCRYPT=false, the dump is stored unencrypted" >&2
fi

# 5. Checksum of the stored file (works without the private key)
( cd "$TMP_DIR" && sha256sum "$STORED" > sha256sums.txt )

# Publish atomically: a crash should not leave a folder that looks complete
mv "$TMP_DIR" "$FINAL_DIR"
echo "[backup:$POSTGRES_DB] stored in $FINAL_DIR"

# 6. Retention: only complete backup folders of this database count, temporary folders start with a dot.
# The names start with a UTC timestamp, so sorting by name sorts by age.
ls -1d "$BACKUP_DIR"/[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]-[0-9][0-9]-[0-9][0-9]-[0-9][0-9]_"$POSTGRES_DB" 2>/dev/null \
  | sort -r | tail -n +"$((BACKUP_KEEP + 1))" \
  | while read -r old; do
      rm -rf "$old"
      echo "[retention:$POSTGRES_DB] removed $old"
    done

echo "[done:$POSTGRES_DB] backup in $FINAL_DIR (keeping the newest $BACKUP_KEEP)"