#!/usr/bin/env bash
# Pack only the runtime extension files (excludes tests, node_modules, docs) into a CRX.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PARENT="$(cd "${ROOT}/.." && pwd)"
KEY="${PARENT}/FocusRead.pem"
OUT="${PARENT}/FocusRead.crx"
BUILD="$(mktemp -d /tmp/focusread-build.XXXXXX)"
PROFILE="$(mktemp -d /tmp/focusread-pack-profile.XXXXXX)"

cleanup() {
  rm -rf "${BUILD}" "${PROFILE}" "${BUILD}.crx"
}
trap cleanup EXIT

if [[ ! -f "${KEY}" ]]; then
  echo "missing signing key: ${KEY}" >&2
  exit 1
fi

for item in manifest.json background content options icons shared; do
  cp -R "${ROOT}/${item}" "${BUILD}/"
done

google-chrome --pack-extension="${BUILD}" --pack-extension-key="${KEY}" \
  --user-data-dir="${PROFILE}" --no-first-run 2>&1 | grep -viE "zygote|histogram" || true

if [[ ! -f "${BUILD}.crx" ]]; then
  echo "packing failed: ${BUILD}.crx was not created" >&2
  exit 1
fi
mv "${BUILD}.crx" "${OUT}"
echo "packed: ${OUT}"
