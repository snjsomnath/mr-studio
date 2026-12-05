#!/bin/bash
# Gets a Mac ready for the scripted run (scripts/mac-run/README.md), in one command:
#
#   bash scripts/mac-run/prepare.sh [--no-install] [--no-main]
#
# 1. Fresh checkouts of main and authoring-model beside your own clone (git worktrees in
#    $RUN/main and $RUN/port), each installed and built (web bundle + release mrstudio).
# 2. The port built as an app and installed as /Applications/MR Studio.app (skip: --no-install).
# 3. The Chalmers table twice: its main and the converted branch (PR 12), in $RUN/chalmers-main
#    and $RUN/chalmers-port. The files that are not in git (the ug-* underground data and any
#    other local file under data/) are HARD-LINKED from your own table: no copy is made, and they
#    never leave this Mac.
# 4. Playwright's WebKit, which draws as the app's own window does.
#
# Your own clones are only fetched, never changed: uncommitted work in them stays as it is.
# Written for the bash 3.2 that ships with macOS.
set -euo pipefail

RUN="${MRS_RUN:-$HOME/GitHub/mr-studio-test-run}"
SRC="${MRS_SRC:-$HOME/GitHub/mr-studio}"
SITE_SRC="${MRS_SITE_SRC:-$HOME/GitHub/mr-studio-site-chalmers}"
PORT_BRANCH="${MRS_PORT_BRANCH:-authoring-model}"
SITE_BRANCH="${MRS_SITE_BRANCH:-claude/project-thread-qc924k}"
INSTALL=1
MAIN=1
for arg in "$@"; do
  case "$arg" in
    --no-install) INSTALL=0 ;;
    --no-main) MAIN=0 ;;
    *) echo "Unknown option $arg" >&2; exit 1 ;;
  esac
done

say() { printf '\n== %s\n' "$*"; }
mkdir -p "$RUN"

# A worktree of $1's origin/$2 at $3, moved to the newest commit (detached: no branch is touched).
worktree() {
  local repo="$1" branch="$2" dir="$3"
  git -C "$repo" fetch --quiet origin "$branch"
  if [ -d "$dir/.git" ] || [ -f "$dir/.git" ]; then
    git -C "$dir" checkout --quiet --force --detach "origin/$branch"
    git -C "$dir" clean -fdq -e node_modules -e target
  else
    git -C "$repo" worktree prune
    git -C "$repo" worktree add --quiet --force --detach "$dir" "origin/$branch"
  fi
  echo "$dir: $(git -C "$dir" log -1 --format='%h %s')"
}

build() {
  local dir="$1"
  say "Building $dir"
  (cd "$dir" && pnpm install --frozen-lockfile --silent && pnpm build >/dev/null && cargo build --release -p mrs-cli --quiet)
  "$dir/target/release/mrstudio" --version || true
}

say "mr-studio checkouts"
[ -d "$SRC/.git" ] || git clone --quiet https://github.com/snjsomnath/mr-studio.git "$SRC"
worktree "$SRC" "$PORT_BRANCH" "$RUN/port"
[ "$MAIN" = 1 ] && worktree "$SRC" main "$RUN/main"
build "$RUN/port"
[ "$MAIN" = 1 ] && build "$RUN/main"

if [ "$INSTALL" = 1 ]; then
  say "Building and installing the app from $PORT_BRANCH"
  (cd "$RUN/port" && pnpm app:build --bundles app)
  APP_BUILT="$(find "$RUN/port/target/release/bundle/macos" -maxdepth 1 -name '*.app' | head -n1)"
  [ -n "$APP_BUILT" ] || { echo "The build made no .app" >&2; exit 1; }
  osascript -e 'tell application "MR Studio" to quit' >/dev/null 2>&1 || true
  sleep 2
  pkill -f "/Applications/MR Studio.app/Contents/MacOS" >/dev/null 2>&1 || true
  rm -rf "/Applications/MR Studio.app"
  ditto "$APP_BUILT" "/Applications/MR Studio.app"
  xattr -dr com.apple.quarantine "/Applications/MR Studio.app" >/dev/null 2>&1 || true
  echo "Installed $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' '/Applications/MR Studio.app/Contents/Info.plist') from $(git -C "$RUN/port" log -1 --format=%h)"
fi

say "The Chalmers table"
[ -d "$SITE_SRC/.git" ] || { echo "No Chalmers table at $SITE_SRC (set MRS_SITE_SRC)" >&2; exit 1; }
worktree "$SITE_SRC" main "$RUN/chalmers-main"
worktree "$SITE_SRC" "$SITE_BRANCH" "$RUN/chalmers-port"
echo "Commits on Chalmers main that the converted branch lacks: $(git -C "$SITE_SRC" rev-list --count "origin/$SITE_BRANCH..origin/main")"
if [ -n "$(git -C "$SITE_SRC" status --porcelain --untracked-files=no)" ]; then
  echo "Your own table has changes not in git (they are not in either test copy):"
  git -C "$SITE_SRC" status --short --untracked-files=no | head -20
fi

# The local-only files: hard links (the same bytes on disk, not a copy), never copies.
linked=0
while IFS= read -r -d '' file; do
  for dest in "$RUN/chalmers-main" "$RUN/chalmers-port"; do
    [ -e "$dest/$file" ] && continue
    mkdir -p "$dest/$(dirname "$file")"
    ln "$SITE_SRC/$file" "$dest/$file" 2>/dev/null || ln -s "$SITE_SRC/$file" "$dest/$file"
  done
  linked=$((linked + 1))
done < <(cd "$SITE_SRC" && git ls-files -z --others --ignored --exclude-standard -- data layers)
echo "Linked $linked local-only files (ug-* data among them) into both copies."
ls "$RUN/chalmers-port/data" | grep -c '^ug-' | xargs -I{} echo "ug-* files in the port copy: {}"

say "Playwright WebKit"
(cd "$RUN/port" && pnpm exec playwright install webkit chromium ffmpeg)

say "Ready"
cat <<EOF
Run it:
  node "$RUN/port/scripts/mac-run/run.cjs" \\
    --main "$RUN/main" --main-site "$RUN/chalmers-main" \\
    --port "$RUN/port" --port-site "$RUN/chalmers-port" \\
    --out "$RUN/out-\$(date +%Y%m%d-%H%M)"
EOF
