#!/system/bin/sh

MODDIR=${0%/*}
SERVICE_D="/data/adb/service.d"
STATUS_SH="$SERVICE_D/kp-next.sh"
KPNDIR="/data/adb/kp-next"
PATH="$MODDIR/bin:$PATH"

mkdir -p "$SERVICE_D"
cp "$MODDIR/status.sh" "$STATUS_SH"
chmod 755 "$STATUS_SH"

if [ -n "$(kpatch hello 2>/dev/null)" ]; then
    mkdir -p "$KPNDIR"
    for kpm in "$KPNDIR"/kpm/*.kpm; do
        [ -s "$kpm" ] || continue
        kpatch kpm load "$kpm" || echo "$(date) load failed: $kpm" >> "$KPNDIR/load-failed.log"
    done
    kpatch event post-fs-data before
fi
