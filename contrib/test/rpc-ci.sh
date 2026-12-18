#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$(mktemp -d); trap 'rm -rf -- "$root"' EXIT
mkdir "$root/tmp"
install -m 700 contrib/test/fake-pi.mjs "$root/pi"
export HOME="$root" TMPDIR="$root/tmp" OCPI_FIXTURE_HOME="$root" OCPI_PI_BINARY="$root/pi"
timeout 90 npm run v2-smoke
