#!/bin/sh
DIR=$(sh tools/build.sh); export DIR
exec node "$@"
