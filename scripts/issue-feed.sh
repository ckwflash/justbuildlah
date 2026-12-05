#!/usr/bin/env bash
# Live feed of comments on ckwflash/justbuildlah issues
# Usage: ./issue-feed.sh [interval_seconds]
set -uo pipefail
REPO="ckwflash/justbuildlah"
INTERVAL="${1:-20}"
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TOKEN=$(grep '^GITHUB_TOKEN=' "$REPO_DIR/.env" | cut -d= -f2- | tr -d '"')
SEEN=/tmp/issue-feed-seen.txt
touch "$SEEN"

echo "📡 Live feed: $REPO (every ${INTERVAL}s, Ctrl-C to stop)"

render() { # $1 = comment id
python3 - "$1" <<'PY'
import json, sys
cid = sys.argv[1]
try:
    comments = json.load(open('/tmp/issue-feed.json'))
except Exception:
    sys.exit(0)
for c in comments:
    if str(c['id']) == cid:
        body = (c.get('body') or '').replace('\r', '')[:500]
        num = c['issue_url'].rstrip('/').split('/')[-1]
        t = c['created_at'][11:16]
        print(f"──── [{t}] issue #{num} · {c['user']['login']}")
        for line in body.split('\n')[:12]:
            print('    ' + line)
        print()
        break
PY
}

FIRST=1
while true; do
  curl -s -H "Authorization: Bearer $TOKEN" \
    "https://api.github.com/repos/$REPO/issues/comments?sort=created&direction=desc&per_page=30" \
    > /tmp/issue-feed.json
  IDS=$(grep -o '"id": [0-9]*' /tmp/issue-feed.json | grep -o '[0-9]*' | awk '{a[NR]=$0} END{for(i=NR;i>=1;i--) print a[i]}')
  for id in $IDS; do
    grep -q "^$id$" "$SEEN" && continue
    echo "$id" >> "$SEEN"
    [ "$FIRST" = "1" ] && continue   # skip backlog on first run
    render "$id"
  done
  FIRST=0
  sleep "$INTERVAL"
done
