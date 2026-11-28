#!/bin/sh
set -e
ansible_dir=deploy/ansible

tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' 0

git bundle create "$tmp/quartz.bundle" develop
sudo install -m 600 "$tmp/quartz.bundle" /opt/quartz.bundle
sudo git init --bare -q /opt/quartz.git
sudo git -C /opt/quartz.git fetch /opt/quartz.bundle +develop:develop

answer=y
if [ -f "$ansible_dir/secrets.yml" ]; then
    printf 'Пересоздать secrets.yml? [y/N] '
    read -r answer
fi
if [ "$answer" = y ]; then
    cp "$ansible_dir/secrets.example.yml" "$tmp/secrets.yml"
    nano "$tmp/secrets.yml"
    ansible-vault encrypt --ask-vault-pass "$tmp/secrets.yml"
    mv "$tmp/secrets.yml" "$ansible_dir/secrets.yml"
fi

ansible-playbook \
    -i localhost, \
    -c local \
    --ask-become-pass \
    --ask-vault-pass \
    -e quartz_repo=/opt/quartz.git \
    "$ansible_dir/singlenode.yml"
