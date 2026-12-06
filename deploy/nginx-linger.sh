#!/bin/sh
# Entrypoint for the frontend and docs containers (nginx images): starts NGINX as the image does and, when the
# container stops, lets NGINX finish its requests and then keeps the container, and so its address, for a few more
# seconds. The proxy keeps an address until it resolves the name again (every 2 s, proxy/nginx.conf): meanwhile a
# refused connection is retried at once on another instance, while an address that is gone fails only after the
# connect timeout, and fails the request if the proxy re-resolves in between (deploy/roll.sh replaces instances).
/docker-entrypoint.sh "$@" &
pid=$!
trap 'kill -QUIT "$pid"; wait "$pid"; sleep 3; exit 0' TERM QUIT INT
wait "$pid"
