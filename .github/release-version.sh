#!/usr/bin/env bash
set -euo pipefail

version=$1
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
series=${version%.*}
patch=${version##*.}
previous=

# A release commit has the triggering push as its only parent, even if main moved.
while read -r tag commit parent; do
  [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.(0|[1-9][0-9]*)$ ]] || continue
  [[ "${tag%.*}" == "v$series" ]] || continue
  if [[ "$parent" == "$GITHUB_SHA" ]]; then
    printf 'TAG=%s\nRELEASE_SHA=%s\n' "$tag" "$commit"
    exit 0
  fi
  candidate=${tag##*.}
  if (( candidate >= patch )); then
    patch=$((candidate + 1))
    previous=$tag
  fi
done
printf 'TAG=v%s.%s\nRELEASE_SHA=\nPREVIOUS_TAG=%s\n' "$series" "$patch" "$previous"
