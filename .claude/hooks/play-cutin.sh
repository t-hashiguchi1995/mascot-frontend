#!/bin/bash
# カットインボイスをランダムに再生する通知スクリプト
DIR="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)/cutin_segments"
mapfile -t files < <(find "$DIR" -name "*.mp3" 2>/dev/null)
count=${#files[@]}
if [ "$count" -gt 0 ]; then
  idx=$((RANDOM % count))
  ffplay -nodisp -autoexit -loglevel quiet "${files[$idx]}" &
fi
exit 0
