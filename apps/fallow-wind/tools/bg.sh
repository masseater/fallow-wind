#!/bin/sh
DIR=$(tools/lab.sh); export DIR
i=0
for g in "$@"; do i=$((i+1)); (timeout 900 node tools/shots.mjs "$g" > /tmp/bg$i 2>&1 &) ; done
