#!/bin/sh
set -eu

fail() { printf '%s\n' "$1" >&2; exit 1; }

mountpoint -q /var/data || fail 'TinyBOS requires a volume mounted at /var/data.'

aircraft=${AIRCRAFT_PROVIDER:-off}
weather=${WEATHER_PROVIDER:-off}
transit=${TRANSIT_PROVIDER:-off}
case "$aircraft" in
  adsb-fi|adsb-lol)
    [ "${AIRCRAFT_QUOTA_DB:-}" = /var/data/aircraft-quota.sqlite ] ||
      fail 'Upstream aircraft requires the mounted quota ledger.'
    ;;
esac
if [ "$aircraft" != off ] && [ "$aircraft" != fixture ] || [ "$weather" != off ] || [ "$transit" != off ]; then
  if [ -n "${FLY_APP_NAME:-}" ]; then
    [ -n "${FLY_MACHINE_ID:-}" ] && [ "$FLY_MACHINE_ID" = "${TINYBOS_FLY_MACHINE_ID:-}" ] ||
      fail 'This Fly Machine is not authorized to poll upstream.'
  fi
fi
if [ "$weather" = noaa ] && [ -n "${FLY_APP_NAME:-}" ]; then
  [ -n "${TINYBOS_ORIGIN_TOKEN:-}" ] || fail 'Deployed NOAA weather requires an origin token.'
fi

# A fresh Fly volume is root-owned. Only change the mount root, then drop privileges.
chown node:node /var/data
umask 077
# Keep the descriptor across exec so the kernel releases it only after the process exits.
exec setpriv --reuid=node --regid=node --init-groups --no-new-privs \
  flock --exclusive --nonblock --conflict-exit-code 73 --no-fork /var/data/.tinybos-poller.lock "$@"
