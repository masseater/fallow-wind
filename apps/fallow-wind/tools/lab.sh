#!/bin/sh
d=$(mktemp -d /tmp/lab-XXXX)
LAB=1 npx vite build --outDir "$d" --logLevel error --minify false >&2 && echo "$d"
