#!/usr/bin/env bash
# Pre-Tool-Use: 設定ファイル保護（二重防御レイヤー）
# 責務: Write/Edit/MultiEdit ツール経由での設定ファイル変更をインターセプトする
# lefthook の protect-config.sh はコミット時の保護として並存させる

input="$(cat)"
tool_name="$(jq -r '.tool_name // empty' <<< "$input")"
file_path="$(jq -r '.tool_input.file_path // .tool_input.path // empty' <<< "$input")"
command_str="$(jq -r '.tool_input.command // empty' <<< "$input")"

block() {
  echo "[config-protect] 設定ファイルへの直接変更はブロックされました: ${1}" >&2
  echo "[config-protect] 問題を修正してください。設定を緩和するのではなく、コードを修正すること。" >&2
  exit 2
}

# Write/Edit/MultiEdit: ファイルパスで判定
if [ -n "$file_path" ]; then
  case "$file_path" in
    *pyproject.toml*|*.ruff.toml*|*ruff.toml*)     block "$file_path" ;;
    *.eslintrc*|*biome.json*|*.prettierrc*)          block "$file_path" ;;
    *lefthook.yml*)                                   block "$file_path" ;;
    *.github/workflows/*.yml*)                        block "$file_path" ;;
    *terraform*/*.tf*)                                block "$file_path" ;;
    *infra*/*.tf*)                                    block "$file_path" ;;
  esac
fi

# Bash: sed -i 等によるファイル変更を検出
if [ -n "$command_str" ]; then
  case "$command_str" in
    *sed*pyproject.toml*|*sed*.ruff.toml*|*sed*ruff.toml*)
      block "pyproject.toml / ruff.toml (via Bash)" ;;
    *sed*biome.json*|*sed*.eslintrc*|*sed*.prettierrc*)
      block "biome.json / eslintrc / prettierrc (via Bash)" ;;
    *sed*lefthook.yml*)
      block "lefthook.yml (via Bash)" ;;
    *sed*.github/workflows/*.yml*)
      block ".github/workflows/*.yml (via Bash)" ;;
  esac
fi

exit 0
