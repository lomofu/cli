#!/bin/sh
# Lomo Fu for macOS. Keep all work inside the function for piped installs.
set -eu

install_lomo() {
  version=1.0.0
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
      previous=c254f734d216200bf54a93c13ebea4487c811d8d35167ed9040b60da0b416ac1
      current=b655daa9bce50f87db3485f8ad11b1d51f14927f3feeeae828f026bd0f6f2cc7
      digest=1fb371168f1bea96edb8c77eb48cb3a72b9c173c4c923accd45891699306b7cf ;;
    Darwin-x86_64)
      arch=x64
      previous=f9e8d9aa08701be2aa3a71ee7e650067a4a87f0d20e4e06808462d5c73420012
      current=36aafa3e195918d2b387ad46a5cd90a9aec406353c5c226fd4a24bacbe0a0317
      digest=52b2092084bfc5afb4dc61bf5d6d066f1eedec3664468d0dba04c2fafa7a69e8 ;;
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
