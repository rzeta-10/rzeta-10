#!/bin/sh
# Reports this Mac's GPU use to the Worker so the profile art can show "online now".
# Run by launchd every 5 minutes (see dev.rzeta.live-beat.plist). Reads its settings from
# ~/.config/rzeta-live/env, which must define LIVE_URL and BEAT_TOKEN.
set -eu
. "$HOME/.config/rzeta-live/env"
gpu=$(ioreg -r -d 1 -c IOAccelerator | sed -nE 's/.*"Device Utilization %"=([0-9]+).*/\1/p' | head -n 1)
chip=$(sysctl -n machdep.cpu.brand_string | tr -cd 'A-Za-z0-9 .-')
curl -fsS -m 10 -X POST "$LIVE_URL/beat" \
  -H "authorization: Bearer $BEAT_TOKEN" -H "content-type: application/json" \
  --data "{\"gpu\":${gpu:-0},\"chip\":\"$chip\"}" >/dev/null
