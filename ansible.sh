#!/bin/sh

set -e

if [ "$#" -eq 0 ]; then
    printf 'Использование: %s user@host [параметры ansible-playbook...]\n' "$0" >&2
    exit 1
fi

target=$1
shift
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ansible_dir=$source_dir/deploy/ansible
image=alpine/ansible:latest

tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' 0

printf 'Пересоздать secrets.yml? [y/N] '
read -r answer

if [ "$answer" = y ] || [ "$answer" = Y ]; then
    cp "$ansible_dir/secrets.example.yml" "$tmp/secrets.yml"
    nano "$tmp/secrets.yml"

    docker run \
        --rm \
        -it \
        --user "$(id -u):$(id -g)" \
        -v "$tmp:/work" \
        --entrypoint ansible-vault \
        "$image" \
        encrypt \
        --ask-vault-pass \
        /work/secrets.yml

    mv "$tmp/secrets.yml" "$ansible_dir/secrets.yml"
fi

if [ ! -f "$ansible_dir/secrets.yml" ]; then
    printf 'Файл secrets.yml отсутствует. Запустите скрипт снова и создайте его.\n' >&2
    exit 1
fi

docker run \
    --rm \
    -it \
    --network host \
    -v "$source_dir:$source_dir:ro" \
    -v "$HOME/.ssh:/root/.ssh:ro" \
    --entrypoint ansible-playbook \
    "$image" \
    -i "$target," \
    --ask-become-pass \
    --ask-vault-pass \
    -e "quartz_source=$source_dir" \
    "$ansible_dir/singlenode.yml" \
    "$@"
