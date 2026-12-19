#!/usr/bin/env bash
set -euo pipefail

REPO="D0DST3R/CubeX"
API_URL="https://api.github.com/repos/${REPO}/releases/latest"

OS="$(uname -s)"
if [[ "$OS" != "Linux" ]]; then
  echo "CubeX install.sh supports Linux only."
  echo "Download Windows or macOS installers at: https://github.com/${REPO}/releases/latest"
  exit 1
fi

ARCH="$(uname -m)"
if [[ "$ARCH" != "x86_64" && "$ARCH" != "amd64" ]]; then
  echo "Unsupported architecture: ${ARCH}. Only x86_64 builds are currently published."
  exit 1
fi

need_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Required command not found: $1"
    exit 1
  fi
}

need_cmd curl

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "Fetching latest CubeX release metadata..."
RELEASE_JSON="$(curl -fsSL -H "Accept: application/vnd.github+json" "$API_URL")"

extract_url() {
  local ext="$1"
  echo "$RELEASE_JSON" | grep -oE "https://github\.com/${REPO}/releases/download/[^\"]+${ext}" | head -n 1 || true
}

if command -v apt >/dev/null 2>&1 && command -v dpkg >/dev/null 2>&1; then
  DEB_URL="$(extract_url '\.deb')"
  if [[ -n "$DEB_URL" ]]; then
    DEB_PATH="${TMP_DIR}/cubex.deb"
    echo "Downloading ${DEB_URL}..."
    curl -fL "$DEB_URL" -o "$DEB_PATH"
    echo "Installing CubeX (.deb)..."
    sudo apt install -y "$DEB_PATH" || sudo dpkg -i "$DEB_PATH"
    echo "CubeX installed successfully. Launch it from your app menu or run: cubex"
    exit 0
  fi
fi

APPIMAGE_URL="$(extract_url '\.AppImage')"
if [[ -z "$APPIMAGE_URL" ]]; then
  echo "Could not find a Linux .AppImage or .deb in the latest release."
  echo "Check https://github.com/${REPO}/releases/latest"
  exit 1
fi

BIN_DIR="${HOME}/.local/bin"
mkdir -p "$BIN_DIR"
DEST="${BIN_DIR}/cubex"

echo "Downloading ${APPIMAGE_URL}..."
curl -fL "$APPIMAGE_URL" -o "$DEST"
chmod +x "$DEST"

echo "CubeX installed to ${DEST}"
if ! echo ":${PATH}:" | grep -q ":${BIN_DIR}:"; then
  echo "Note: add ${BIN_DIR} to your PATH to run 'cubex' from anywhere."
fi
