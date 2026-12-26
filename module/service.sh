#!/bin/sh

MODDIR=${0%/*}
PATH="$MODDIR/bin:$PATH"

if [ -z "$(kpatch hello)" ]; then
    touch "$MODDIR/unresolved"
    exit 0
fi

until [ "$(getprop sys.boot_completed)" = "1" ]; do
    sleep 1
done

kpatch event boot-completed
