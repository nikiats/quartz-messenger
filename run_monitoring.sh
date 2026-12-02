#!/bin/sh

set -e

if [ "$#" -ne 1 ]; then
    printf 'Usage: %s user@host\n' "$0" >&2
    exit 1
fi

docker run \
    --rm \
    -it \
    --network host \
    -v "$(pwd):$(pwd):ro" \
    -v "$(pwd)/.ssh:/root/.ssh" \
    --entrypoint ansible-playbook \
    alpine/ansible:latest \
    -i "$1," \
    --ask-become-pass \
    "$(pwd)/deploy/ansible/monitoring.yml"
