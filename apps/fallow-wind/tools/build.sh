#!/bin/sh
d=$(mktemp -d /tmp/game-XXXX)
npx vite build --outDir "$d" --logLevel error 1>&2 && echo "$d"
