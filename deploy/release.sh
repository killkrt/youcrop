#!/bin/bash
# Builds the image for an x86-64 server and pushes it to Docker Hub, as :<date>-<commit> and :latest.
# Run it from main, with everything committed. Needs `docker login` once. See docs/unraid.md.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

IMAGE=${IMAGE:-killkrt/youcrop}

if [[ -n "$(git status --porcelain)" ]]; then
  echo "There are changes not committed: the version would not say what is inside" >&2
  exit 2
fi
if [[ "$(git branch --show-current)" != main ]]; then
  echo "Not on main" >&2
  exit 2
fi

VERSION=$(git log -1 --format=%cd-%h --date=format:%Y.%m.%d)

echo "== Building $IMAGE:$VERSION"
# Without attestations: one plain manifest, whose digest Unraid can compare to find updates.
docker buildx build --platform linux/amd64 --provenance=false --sbom=false --load \
  -t "$IMAGE:$VERSION" -t "$IMAGE:latest" .
docker push "$IMAGE:$VERSION"
docker push "$IMAGE:latest"
echo "== Released $VERSION"
