#!/bin/sh
# Lomo Fu for macOS. Keep all work inside the function for piped installs.
set -eu

install_lomo() {
  version=1.0.3
  prefix=${LOMO_PREFIX:-"$HOME/.local"}
  if [ "$#" -ne 0 ]; then
    if [ "$#" -ne 2 ] || [ "$1" != --prefix ] || [ -z "$2" ]; then
      echo 'Usage: install.sh [--prefix DIRECTORY]' >&2
      return 2
    fi
    prefix=$2
  fi
  case "$prefix" in
    /*) ;;
    *) echo 'Choose an absolute installation prefix.' >&2; return 2 ;;
  esac
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64)
      arch=arm64
      previous=1b4c5d8db5989e7e0691b58b2ea2fec213a06bcdb4e52bf3c1abdc13f7a31e26
      current=23dee00dde3e3770ec398cdc278bf6f9ae442a860a8eaccf4fb84e9ee0a4cef9
      digest=dc4cad0a9b85ebb40b5056f92c855047904f9737c4f172e35fd1adf03884237a ;;
    Darwin-x86_64)
      arch=x64
      previous=f6780c5889900b3d98be6ce57fc25c5168ff9d58aa133c6b59a079855712373e
      current=6be3a418b58a6071fe3e4cd442a9d5530bb2b789a493931c98e5eb9bd4fd67b4
      digest=f1a78009129c2636621189d7ca7cf3b4ee45a6babbbe0f8565de6d05c05da1fe ;;
    *) echo 'This installer requires macOS on Apple silicon or Intel.' >&2; return 1 ;;
  esac
  archive="lomo-$version-darwin-$arch.tar.gz"
  url="https://github.com/lomofu/cli/releases/download/v$version/$archive"
  bin="$prefix/bin/lomo"
  work=$(mktemp -d "${TMPDIR:-/tmp}/lomo-install.XXXXXXXX")
  trap 'rm -rf -- "$work"' EXIT
  trap 'exit 1' INT TERM HUP
  printf 'Lomo Fu  /  JARVIS   v%s  ·  macOS %s\n' "$version" "$arch"
  curl -qfsSL --proto '=https' --proto-redir '=https' --retry 2 --connect-timeout 15 -o "$work/$archive" "$url"
  (
    cd "$work"
    printf '%s  %s\n' "$digest" "$archive" | shasum -a 256 -c -
    tar -xzf "$archive" lomo
    printf '%s  lomo\n' "$current" | shasum -a 256 -c -
    codesign --verify lomo
  )
  if [ -L "$bin" ]; then
    echo "Refusing to replace a symbolic link: $bin" >&2
    return 1
  elif [ -f "$bin" ] && [ -x "$bin" ] && cmp -s "$work/lomo" "$bin"; then
    echo "Already installed: $bin"
  elif [ -f "$bin" ] && [ "$(shasum -a 256 "$bin" | cut -d ' ' -f 1)" = "$previous" ]; then
    stage=$(mktemp -d "$prefix/bin/.lomo-upgrade.XXXXXXXX")
    trap 'rm -rf -- "$work" "$stage"' EXIT
    install -m 755 "$work/lomo" "$stage/lomo"
    cmp -s "$work/lomo" "$stage/lomo"
    mv -f "$stage/lomo" "$bin"
    echo "Updated $bin"
  else
    "$work/lomo" install --prefix "$prefix"
  fi
  printf 'Ready. Try "%s" or "%s doctor".\n' "$bin" "$bin"
}
install_lomo "$@"
