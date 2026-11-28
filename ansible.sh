#!/bin/sh
set -e
ansible_dir=deploy/ansible

tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' 0

answer=y
if [ -f "$ansible_dir/secrets.yml" ]; then
    printf 'Пересоздать secrets.yml? [y/N] '
    read -r answer
fi
if [ "$answer" = y ]; then
	# настройка секретов конфига
    cp "$ansible_dir/secrets.example.yml" "$tmp/secrets.yml"
    nano "$tmp/secrets.yml"
    ansible-vault encrypt --ask-vault-pass "$tmp/secrets.yml"
    mv "$tmp/secrets.yml" "$ansible_dir/secrets.yml"
fi

# запуск плейбука для развертывания мессенджера целиком
ansible-playbook \
    -i localhost, \
    -c local \
    --ask-become-pass \
    --ask-vault-pass \
    -e "quartz_source=$PWD" \
    "$ansible_dir/singlenode.yml"
