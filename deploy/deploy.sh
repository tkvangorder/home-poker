#!/bin/bash
# Puts a version of the app on the server, with the compose.yml of that same version:
#   deploy/deploy.sh              the latest main
#   deploy/deploy.sh <commit>     that commit, for example to roll back
# Downloads first, and restarts nothing until you say yes. Needs the "home-poker" SSH host; see deployment.md.
# shellcheck disable=SC2029  # $tag is meant to be filled in here, not on the server.
set -euo pipefail
cd "$(dirname "$0")/.."

git fetch --quiet origin
tag=$(git rev-parse --verify --quiet "${1:-origin/main}^{commit}") || { echo "Unknown commit: $1" >&2; exit 1; }
# Only main has images.
git merge-base --is-ancestor "$tag" origin/main || { echo "$tag is not on main, so it has no image." >&2; exit 1; }

current=$(ssh -n home-poker 'cd /opt/poker && grep -q "^IMAGE_TAG=" .env && sed -n "s/^IMAGE_TAG=//p" .env') ||
  { echo "Cannot read IMAGE_TAG from /opt/poker/.env on the server." >&2; exit 1; }

echo "On the server: $(git log -1 --format='%h %s' "$current" 2>/dev/null || echo "$current")"
echo "To deploy:     $(git log -1 --format='%h %s' "$tag")"
if git merge-base --is-ancestor "$tag" "$current" 2>/dev/null && [ "$tag" != "$current" ]; then
  echo "This is a ROLLBACK. If the newer version changed how data is stored, check that this one can read it."
fi

# Beside the current file until confirmed. A missing image stops the script here, with nothing changed.
echo "Downloading..."
git show "$tag:deploy/compose.yml" | ssh home-poker 'cat > /opt/poker/compose.next.yml'
ssh -n home-poker "cd /opt/poker && IMAGE_TAG=$tag docker compose -f compose.next.yml pull --quiet" ||
  { echo "Download failed; nothing was changed. Has CI finished for this commit?" >&2; exit 1; }

echo "Changes to compose.yml:"
ssh -n home-poker 'cd /opt/poker && diff -uN compose.yml compose.next.yml && echo "none"' || true

read -rp "Deploy now? Games pause for a few seconds. [y/N] " answer
case $answer in
  y | Y | yes) ;;
  *) ssh -n home-poker 'rm /opt/poker/compose.next.yml'; echo "Cancelled; nothing was changed."; exit 1 ;;
esac

ssh -n home-poker "cd /opt/poker && mv compose.next.yml compose.yml && sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=$tag/' .env && docker compose up -d"

echo "Waiting for the app to start..."
if ssh -n home-poker 'cd /opt/poker && for _ in $(seq 60); do docker compose logs --no-log-prefix app 2>/dev/null | grep "Started HomePoker" >/dev/null && exit 0; sleep 2; done; exit 1'; then
  ssh -n home-poker 'cd /opt/poker && docker compose ps'
  echo "Deployed."
  [ "$tag" = "$current" ] || echo "To undo: deploy/deploy.sh $current"
else
  ssh -n home-poker 'cd /opt/poker && docker compose ps -a && docker compose logs --tail 40 app' || true
  echo "The app did not start within two minutes." >&2
  [ "$tag" = "$current" ] || echo "To go back: deploy/deploy.sh $current" >&2
  exit 1
fi
