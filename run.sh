#!/bin/sh

set -e

if [ "$#" -ne 1 ]; then
    printf 'Usage: %s user@host\n' "$0" >&2
    exit 1
fi

tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' 0

printf 'Пересоздать secrets.yml? [y/N] '
read -r answer

if [ "$answer" = y ] || [ "$answer" = Y ]; then
    cp deploy/ansible/secrets.example.yml "$tmp/secrets.yml"
    nano "$tmp/secrets.yml"

    docker run \
        --rm \
        -it \
        --user "$(id -u):$(id -g)" \
        -e ANSIBLE_LOCAL_TEMP=/tmp/ansible \
        -v "$tmp:/work" \
        --entrypoint ansible-vault \
        alpine/ansible:latest \
        encrypt \
        --ask-vault-pass \
        /work/secrets.yml

    mv "$tmp/secrets.yml" deploy/ansible/secrets.yml
fi

if [ ! -f deploy/ansible/secrets.yml ]; then
    printf 'Файл secrets.yml отсутствует. Запустите скрипт снова и создайте его.\n' >&2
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
    --ask-vault-pass \
    -e "quartz_source=$(pwd)" \
    "$(pwd)/deploy/ansible/singlenode.yml"
