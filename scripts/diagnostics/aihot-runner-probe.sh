#!/usr/bin/env bash
# Diagnostic only: compare what a GitHub-hosted runner sees from aihot.news with what a
# desktop sees. Serial and slow on purpose; never run this against detail pages.
set -u
UA='Mojing-AI-Radar/0.4 (+https://github.com/pursuerlin/miniapp-ai-radar)'
URL='https://aihot.news/api/v1/items?mode=all&window=7d&limit=1'
OUT=aihot-probe.txt
: > "$OUT"
say(){ printf '%s\n' "$*" | tee -a "$OUT"; }

probe(){ # label, extra curl args...
  local label=$1; shift
  local hdr body meta
  hdr=$(mktemp); body=$(mktemp)
  meta=$(curl -sS --max-time 40 --compressed -H 'Accept: application/json' -H "User-Agent: $UA" "$@" "$URL" -o "$body" -D "$hdr" \
    -w 'http=%{http_code} ip=%{remote_ip} ver=%{http_version} t_connect=%{time_connect} t_appconnect=%{time_appconnect} t_total=%{time_total}' 2>&1)
  say "## $label"
  say "$meta"
  grep -iE '^(HTTP/|server:|date:|retry-after:|eo-|x-nws-|x-aihot-|content-encoding:|cache-control:|via:|x-cache)' "$hdr" | sed 's/^/  H /' | tee -a "$OUT"
  say "  B $(head -c 300 "$body" | tr '\n' ' ')"
  rm -f "$hdr" "$body"
}

say "== started $(date -u +%FT%TZ) on $(hostname)"
say "== egress"
curl -s --max-time 15 https://ipinfo.io/json 2>&1 | tee -a "$OUT"; say
say "== dns"
for r in '' '@8.8.8.8' '@1.1.1.1' '@168.63.129.16' '@223.5.5.5'; do
  say "-- resolver ${r:-default} A: $(dig +short $r aihot.news A 2>&1 | tr '\n' ' ')"
  say "-- resolver ${r:-default} AAAA: $(dig +short $r aihot.news AAAA 2>&1 | tr '\n' ' ')"
done
say "-- NS: $(dig +short aihot.news NS 2>&1 | tr '\n' ' ')"
say "-- CNAME NS: $(dig +short aihot.news.eo.dnse2.com NS 2>&1 | tr '\n' ' ')"

say "== matrix (default resolution, one request at a time, 3s apart)"
probe 'curl default'
sleep 3
probe 'curl http1.1' --http1.1
sleep 3
probe 'curl no user-agent' -H 'User-Agent:'
sleep 3
probe 'curl no accept-encoding (expect 406 if compression required)' -H 'Accept-Encoding: identity'
sleep 3
probe 'curl no compression header at all' --no-compressed
sleep 3

say "== node fetch exactly like scripts/collect-aihot.mjs"
node scripts/diagnostics/aihot-runner-probe.mjs 2>&1 | tee -a "$OUT"
sleep 3

say "== pinned edge IPs (same nodes a desktop resolves)"
for ip in 121.204.231.154 124.72.129.109 218.92.141.99 223.215.161.212; do
  probe "curl --resolve $ip" --resolve "aihot.news:443:$ip"
  sleep 3
done

say "== TLS detail (default resolution)"
curl -sS -v --max-time 30 --compressed -H 'Accept: application/json' -H "User-Agent: $UA" "$URL" -o /dev/null 2>&1 \
  | grep -iE 'SSL connection using|ALPN|subject:|issuer:|^[*<>] (GET|Host|HTTP/)|Connected to|Trying' | tee -a "$OUT"

say "== route to the first resolved address"
first=$(dig +short aihot.news A | head -1)
say "first=$first"
if command -v traceroute >/dev/null; then timeout 90 traceroute -T -p 443 -m 20 -w 2 "$first" 2>&1 | tee -a "$OUT"; fi

say "== watch loop: one default-resolution request every ${WATCH_INTERVAL:-30}s for ${WATCH_MINUTES:-15} min"
end=$(( $(date +%s) + ${WATCH_MINUTES:-15} * 60 ))
n=0
while [ "$(date +%s)" -lt "$end" ]; do
  n=$((n+1))
  hdr=$(mktemp); body=$(mktemp)
  meta=$(curl -sS --max-time 40 --compressed -H 'Accept: application/json' -H "User-Agent: $UA" "$URL" -o "$body" -D "$hdr" \
    -w 'http=%{http_code} ip=%{remote_ip} ver=%{http_version} t_total=%{time_total}' 2>&1)
  extra=$(grep -iE '^(retry-after:|eo-log-uuid:|x-nws-log-uuid:|eo-cache-status:|server:)' "$hdr" | tr -d '\r' | tr '\n' ' ')
  say "$(date -u +%FT%TZ) #$n $meta | $extra | $(head -c 160 "$body" | tr '\n' ' ')"
  rm -f "$hdr" "$body"
  sleep "${WATCH_INTERVAL:-30}"
done
say "== finished $(date -u +%FT%TZ)"
