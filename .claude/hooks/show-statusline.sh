#!/bin/bash
# show-statusline.sh — CCのstatusline hookエントリポイント
# set -euo pipefail は意図的に省略（部分的に失敗しても残りを表示する設計）

input=$(cat)

# === stdin JSONから一括抽出 ===
{
  read -r session_id; read -r project_dir; read -r current_dir; read -r context_remaining
} < <(echo "$input" | jq -r '
  (.session_id // ""), (.workspace.project_dir // ""),
  (.workspace.current_dir // .cwd // ""),
  (.context_window.remaining_percentage // "")
' 2>/dev/null)

# パス表示（📁 ~/project > subdir）
display_path=""
if [ -n "$project_dir" ]; then
  project_short="${project_dir/#$HOME/~}"
  if [ -n "$current_dir" ] && [ "$current_dir" != "$project_dir" ] && \
     [[ "$current_dir" == "$project_dir"/* ]]; then
    display_path="${project_short} > ${current_dir##*/}"
  else
    display_path="${project_short}"
  fi
fi

# Gitブランチ取得
git_branch=""
target_dir="${current_dir:-$project_dir}"
[ -n "$target_dir" ] && [ -d "$target_dir" ] && \
  git_branch=$(git -C "$target_dir" branch --show-current 2>/dev/null)

# === コスト情報（stdin JSON + calc-daily-cost.py） ===
{
  read -r model_name; read -r session_cost
  read -r total_duration_ms; read -r api_duration_ms
} < <(echo "$input" | jq -r '
  (.model.display_name // ""), (.cost.total_cost_usd // ""),
  (.cost.total_duration_ms // ""), (.cost.total_api_duration_ms // "")
' 2>/dev/null)

# ミリ秒→人間可読フォーマット
format_duration() {
  local ms="$1"
  [ -z "$ms" ] || [ "$ms" = "null" ] && return
  local s=$((ms / 1000)) d=$((s / 86400)) h=$(((s % 86400) / 3600)) m=$(((s % 3600) / 60))
  if [ "$d" -gt 0 ]; then echo "${d}d ${h}h"
  elif [ "$h" -gt 0 ]; then echo "${h}h ${m}m"
  else echo "${m}m"; fi
}

session_cost_display=""
[ -n "$session_cost" ] && [ "$session_cost" != "null" ] && \
  session_cost_display=$(printf '$%.2f' "$session_cost")

# 日次コスト・バーンレート（calc-daily-cost.py、60秒キャッシュ）
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
daily_cost_json=""
command -v uv >/dev/null 2>&1 && \
  daily_cost_json=$(uv run "$SCRIPT_DIR/calc-daily-cost.py" 2>/dev/null)

daily_cost_display="" burn_rate_display=""
if [ -n "$daily_cost_json" ]; then
  dc=$(echo "$daily_cost_json" | jq -r '.daily_cost // ""' 2>/dev/null)
  br=$(echo "$daily_cost_json" | jq -r '.burn_rate_cost_per_hour // ""' 2>/dev/null)
  [ -n "$dc" ] && [ "$dc" != "null" ] && daily_cost_display=$(printf '$%.2f' "$dc")
  [ -n "$br" ] && [ "$br" != "null" ] && burn_rate_display="$(printf '$%.2f' "$br") hour"
fi

# === rate_limits表示 ===
usage_display=$(echo "$input" | uv run --python 3.11 python -c '
import json, sys
from datetime import datetime, timezone, timedelta
try:
    data = json.load(sys.stdin)
    rl = data.get("rate_limits") or {}
    jst = timezone(timedelta(hours=9))
    parts = []
    for key, label in [("five_hour", "5h"), ("seven_day", "7d")]:
        info = rl.get(key) or {}
        u = info.get("used_percentage")
        if u is None: continue
        u = max(0, min(100, int(u)))
        f = u // 10
        bar = "\u2588" * f + "\u2591" * (10 - f)
        c = "\033[32m" if u < 40 else "\033[33m" if u < 70 else "\033[31m"
        r = info.get("resets_at")
        reset = ""
        if r:
            try:
                dt = datetime.fromtimestamp(r, tz=jst) if isinstance(r, (int, float)) \
                     else datetime.fromisoformat(str(r).replace("Z", "+00:00")).astimezone(jst)
                wd = "月火水木金土日"[dt.weekday()]
                reset = f" ~{dt.hour}:{dt.minute:02d}" if key == "five_hour" \
                        else f" ~{dt.month}/{dt.day}({wd}){dt.hour}:{dt.minute:02d}"
            except Exception: pass
        parts.append(f"{label} {c}{bar}\033[0m {u}%{reset}")
    if parts: print(" | ".join(parts))
except Exception: pass
' 2>/dev/null)

# === コンテキスト消費率 ===
context_display=""
if [ -n "$context_remaining" ] && [ "$context_remaining" != "null" ]; then
  ctx_remain="${context_remaining%.*}"
  [ "$ctx_remain" -lt 0 ] 2>/dev/null && ctx_remain=0
  [ "$ctx_remain" -gt 100 ] 2>/dev/null && ctx_remain=100
  ctx_used=$((100 - ctx_remain))
  filled=$((ctx_used / 10)); empty=$((10 - filled))
  bar=""; for ((i=0;i<filled;i++)); do bar+="█"; done; for ((i=0;i<empty;i++)); do bar+="░"; done
  if [ "$ctx_used" -lt 40 ]; then color=$'\033[32m'
  elif [ "$ctx_used" -lt 70 ]; then color=$'\033[33m'
  else color=$'\033[31m'; fi
  reset=$'\033[0m'
  context_display="ctx ${color}${bar}${reset} ${ctx_used}%"
fi

# === 3行出力 ===
line1=""
[ -n "$session_id" ] && line1="📍 ${session_id}"
[ -n "$display_path" ] && line1="${line1:+$line1 | }📁 ${display_path}"
[ -n "$git_branch" ] && line1="${line1:+$line1 | }🌿 ${git_branch}"

cost_line=""
if [ -n "$model_name" ]; then
  cost_line="🤖 ${model_name}"
  [ -n "$session_cost_display" ] && cost_line="$cost_line | 💰 ${session_cost_display} session"
  [ -n "$burn_rate_display" ] && cost_line="$cost_line | ${burn_rate_display}"
  [ -n "$daily_cost_display" ] && cost_line="$cost_line | ${daily_cost_display} today"
  elapsed=$(format_duration "$total_duration_ms")
  thinking=$(format_duration "$api_duration_ms")
  [ -n "$elapsed" ] && cost_line="$cost_line | ⏱️ ${elapsed} elapsed"
  [ -n "$thinking" ] && cost_line="$cost_line | ${thinking} thinking"
fi

line3=""
[ -n "$context_display" ] && line3="$context_display"
[ -n "$usage_display" ] && line3="${line3:+$line3 | }$usage_display"

echo "$line1"
[ -n "$cost_line" ] && echo "$cost_line"
[ -n "$line3" ] && echo "⏳ $line3"