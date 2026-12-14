#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="/home/mizuki/.gemini/antigravity/scratch/campus-flow"
TARGET_DIR="/mnt/d/Antigravity/Making/CampusFlow-App"

cd "$PROJECT_DIR"
npm run build

mkdir -p "$TARGET_DIR"
rm -rf "$TARGET_DIR/dist" "$TARGET_DIR/electron" "$TARGET_DIR/downloads"
cp -r "$PROJECT_DIR/dist" "$TARGET_DIR/dist"
cp -r "$PROJECT_DIR/electron" "$TARGET_DIR/electron"
if [ -d "$PROJECT_DIR/resources/downloads" ]; then
  mkdir -p "$TARGET_DIR/downloads"
  cp -r "$PROJECT_DIR/resources/downloads/." "$TARGET_DIR/downloads/"
fi

APP_VERSION=$(node -p "require('./package.json').version")
cat > "$TARGET_DIR/package.json" <<EOF
{
  "name": "campus-flow",
  "version": "$APP_VERSION",
  "private": true,
  "description": "CampusFlow Desktop Runtime",
  "main": "electron/main.cjs",
  "dependencies": {
    "electron": "^33.2.1"
  }
}
EOF

echo "Synced dist/ and electron/ to $TARGET_DIR"
