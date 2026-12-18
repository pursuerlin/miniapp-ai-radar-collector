#!/usr/bin/env bash
# Diagnostic only: during one window, ask the same edge node addresses in turn, so a 522
# burst on one node can be compared with the other nodes at the same moment. Serial, slow.
set -u
UA='Mojing-AI-Radar/0.4 (+https://github.com/pursuerlin/miniapp-ai-radar)'
URL='https://aihot.news/api/v1/items?mode=all&window=7d&limit=1'
OUT=aihot-probe-nodes.txt
: > "$OUT"
say(){ printf '%s\n' "$*" | tee -a "$OUT"; }
say "== started $(date -u +%FT%TZ) on $(hostname) $(curl -s --max-time 15 https://ipinfo.io/ip)"
say "== default DNS: $(dig +short aihot.news A | tr '\n' ' ')"
end=$(( $(date +%s) + ${WATCH_MINUTES:-20} * 60 ))
n=0
while [ "$(date +%s)" -lt "$end" ]; do
  n=$((n+1))
  for target in default 43.159.99.102 43.159.98.107 218.92.141.99 121.204.231.154; do
    hdr=$(mktemp); body=$(mktemp)
    args=()
    [ "$target" = default ] || args=(--resolve "aihot.news:443:$target")
    meta=$(curl -sS --max-time 40 --compressed -H 'Accept: application/json' -H "User-Agent: $UA" "${args[@]}" "$URL" -o "$body" -D "$hdr" \
      -w 'http=%{http_code} ip=%{remote_ip} t_total=%{time_total}' 2>&1)
    extra=$(grep -iE '^(retry-after:|eo-log-uuid:|eo-cache-status:|server:)' "$hdr" | tr -d '\r' | tr '\n' ' ')
    say "$(date -u +%FT%TZ) #$n $target $meta | $extra"
    rm -f "$hdr" "$body"
    sleep 6
  done
done
say "== finished $(date -u +%FT%TZ)"
