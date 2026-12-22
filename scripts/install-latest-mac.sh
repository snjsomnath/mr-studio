#!/bin/bash
# Installs the newest published MR Studio release on this Mac, in one command (#258).
#
#   bash scripts/install-latest-mac.sh            # the latest release
#   bash scripts/install-latest-mac.sh v0.15.0    # a given release
#   bash scripts/install-latest-mac.sh --main     # the preview build of main, not released yet (#1221)
#   bash scripts/install-latest-mac.sh --pr 1220  # the build of a pull request, to try it before merging
#
# A preview comes from the build that every merge to main and every pull request makes (the
# "Desktop app" workflow keeps the dmg for a while). Downloading it needs the GitHub command line
# signed in once: `brew install gh && gh auth login`.
#
# It downloads the macOS dmg from GitHub, quits a running MR Studio, replaces
# "/Applications/MR Studio.app" and clears the download quarantine, so the app opens
# without the right click, Open step. Tables in ~/Documents/MR Studio are not touched.
# It also links /usr/local/bin/mrstudio to the command inside the app (#370), so a new Terminal
# finds `mrstudio`; that asks for your password once when the folder needs it. Pass --no-cli to
# skip the link.
# Written for the bash 3.2 that ships with macOS.

set -euo pipefail

REPO="snjsomnath/mr-studio"
APP="/Applications/MR Studio.app"
TAG=""
LINK_CLI=1
PREVIEW=""
while [ $# -gt 0 ]; do
  case "$1" in
    --no-cli) LINK_CLI=0 ;;
    --main) PREVIEW="main" ;;
    --pr)
      shift
      PREVIEW="pr:${1:-}"
      ;;
    *) TAG="$1" ;;
  esac
  shift
done
CLI="$APP/Contents/MacOS/mrstudio"
LINK="/usr/local/bin/mrstudio"

# Links the mrstudio command, the same as MR Studio > Install command line tool. Never fatal:
# the app is installed either way.
link_cli() {
  [ "$LINK_CLI" = 1 ] || return 0
  if [ ! -x "$CLI" ]; then
    echo "This version has no mrstudio command inside the app; skipping the link."
    return 0
  fi
  if [ -L "$LINK" ] && [ "$(readlink "$LINK")" = "$CLI" ]; then
    return 0
  fi
  if [ -e "$LINK" ] && [ ! -L "$LINK" ]; then
    echo "$LINK is a separate copy of mrstudio; leaving it. Delete it and run this again to link the app's own."
    return 0
  fi
  if mkdir -p "$(dirname "$LINK")" 2>/dev/null && ln -sfn "$CLI" "$LINK" 2>/dev/null; then
    echo "Linked $LINK, so Terminal finds mrstudio."
  else
    echo "Linking $LINK needs your password (sudo)…"
    if sudo mkdir -p "$(dirname "$LINK")" && sudo ln -sfn "$CLI" "$LINK"; then
      echo "Linked $LINK, so Terminal finds mrstudio."
    else
      echo "The mrstudio command was not linked. MR Studio > Install command line tool does the same later."
    fi
  fi
}

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This script is for macOS. On Windows, run the setup .exe from the release page." >&2
  exit 1
fi

# The dmg of a preview build (#1221), downloaded from the build's run.
preview_dmg() {
  if ! command -v gh >/dev/null 2>&1; then
    echo "A preview build needs the GitHub command line: brew install gh && gh auth login" >&2
    exit 1
  fi
  # main: its newest build. A pull request: the build of its newest commit only, since a branch
  # name can come back for a later pull request.
  local branch="main" want=".workflow_run.head_branch == \"main\""
  if [ "${PREVIEW#pr:}" != "$PREVIEW" ]; then
    local number="${PREVIEW#pr:}"
    case "$number" in ''|*[!0-9]*) echo "Give the pull request's number: --pr 1220" >&2; exit 1 ;; esac
    local head
    head="$(gh api "repos/$REPO/pulls/$number" --jq .head.sha)" || exit 1
    branch="pull request $number"
    want=".workflow_run.head_sha == \"$head\""
  fi
  local found
  found="$(gh api "repos/$REPO/actions/artifacts?name=mr-studio-macos&per_page=100" \
    --jq "[.artifacts[] | select(.expired | not) | select($want)][0] | \"\\(.workflow_run.id) \\(.workflow_run.head_sha)\"")" || exit 1
  if [ -z "$found" ] || [ "$found" = "null null" ]; then
    echo "No macOS build of $branch is kept. Its build may still be running; try again in a few minutes." >&2
    exit 1
  fi
  local run="${found%% *}" sha="${found#* }"
  echo "Downloading the build of $branch at ${sha:0:7}…"
  gh run download "$run" -R "$REPO" -n mr-studio-macos -D "$WORK/preview" || exit 1
  DMG="$(find "$WORK/preview" -name '*.dmg' | head -n1)"
  [ -n "$DMG" ] || { echo "That build has no dmg." >&2; exit 1; }
  VERSION="preview of $branch (${sha:0:7})"
}

WORK="$(mktemp -d -t mrstudio-install)"
MOUNT="$WORK/mount"
cleanup() {
  if [ -d "$MOUNT" ]; then hdiutil detach -quiet "$MOUNT" >/dev/null 2>&1 || true; fi
  rm -rf "$WORK"
}
trap cleanup EXIT

INSTALLED=""
if [ -f "$APP/Contents/Info.plist" ]; then
  INSTALLED="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist" 2>/dev/null || true)"
fi

if [ -n "$PREVIEW" ]; then
  preview_dmg
else
if [ -n "$TAG" ]; then
  API="https://api.github.com/repos/$REPO/releases/tags/$TAG"
else
  API="https://api.github.com/repos/$REPO/releases/latest"
fi

echo "Asking GitHub for the release…"
JSON="$(curl -fsSL -H 'Accept: application/vnd.github+json' "$API")" || {
  echo "Could not reach GitHub ($API)." >&2
  exit 1
}

VERSION="$(printf '%s' "$JSON" | grep -m1 '"tag_name"' | sed -E 's/.*"tag_name": *"([^"]+)".*/\1/')"
URL="$(printf '%s' "$JSON" | grep '"browser_download_url"' | grep -E '\.dmg"' | head -n1 | sed -E 's/.*"browser_download_url": *"([^"]+)".*/\1/')"
if [ -z "$URL" ]; then
  echo "Release $VERSION has no macOS dmg yet. Its build may still be running; try again in a few minutes." >&2
  exit 1
fi

if [ -n "$INSTALLED" ] && [ "v$INSTALLED" = "$VERSION" ]; then
  echo "MR Studio $VERSION is already installed."
  link_cli
  exit 0
fi

echo "Downloading ${VERSION}…"
DMG="$WORK/MR-Studio.dmg"
curl -fL --progress-bar -o "$DMG" "$URL"
fi

mkdir -p "$MOUNT"
hdiutil attach -quiet -nobrowse -readonly -mountpoint "$MOUNT" "$DMG"
SOURCE="$(find "$MOUNT" -maxdepth 1 -name '*.app' | head -n1)"
if [ -z "$SOURCE" ]; then
  echo "The dmg holds no app." >&2
  exit 1
fi

if pgrep -x "mr-studio" >/dev/null 2>&1 || pgrep -f "$APP/Contents/MacOS" >/dev/null 2>&1; then
  echo "Quitting MR Studio…"
  osascript -e 'tell application "MR Studio" to quit' >/dev/null 2>&1 || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    pgrep -f "$APP/Contents/MacOS" >/dev/null 2>&1 || break
    sleep 1
  done
  pkill -f "$APP/Contents/MacOS" >/dev/null 2>&1 || true
fi

echo "Installing to ${APP}…"
rm -rf "$APP"
ditto "$SOURCE" "$APP"
xattr -dr com.apple.quarantine "$APP" >/dev/null 2>&1 || true

if [ -n "$INSTALLED" ]; then
  echo "MR Studio $VERSION is installed (was v$INSTALLED)."
else
  echo "MR Studio $VERSION is installed."
fi
link_cli
