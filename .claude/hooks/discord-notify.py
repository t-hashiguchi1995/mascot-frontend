#!/usr/bin/env python3
"""Claude Code → Discord notification via webhook.

環境変数 CLAUDE_DISCORD_WEBHOOK_URL が必要。
source .env で注入すること（1Password経由で生成）。

セキュリティ注意:
- Webhook URLをこのファイルや settings.json に直書きしない
- .env は .gitignore / .aiignore で除外済みであること
"""

import json
import os
import sys
import urllib.request

WEBHOOK_URL = os.environ.get("CLAUDE_DISCORD_WEBHOOK_URL", "")
if not WEBHOOK_URL:
    sys.exit(0)

data = json.load(sys.stdin)
event = data.get("hook_event_name", "Unknown")
cwd = data.get("cwd", "")
session_id = data.get("session_id", "")[:8]

title = ""
message = ""
color = 5814783


def extract_last_message(transcript_path: str, role: str, limit: int = 200) -> str:
    if not transcript_path or not os.path.isfile(transcript_path):
        return ""
    with open(transcript_path, "r", encoding="utf-8") as f:
        lines = f.readlines()
    for line in reversed(lines):
        try:
            entry = json.loads(line)
        except json.JSONDecodeError:
            continue
        if entry.get("type") != role:
            continue
        content = entry.get("message", {}).get("content", "")
        if isinstance(content, str):
            text = content
        elif isinstance(content, list):
            texts = [
                c["text"]
                for c in content
                if isinstance(c, dict) and c.get("type") == "text" and c.get("text")
            ]
            text = texts[0] if texts else ""
        else:
            continue
        if text:
            return text[:limit] + "..." if len(text) > limit else text
    return ""


if event == "Stop":
    if data.get("stop_hook_active"):
        sys.exit(0)
    title = "✅ 返信完了"
    color = 3066993
    transcript = data.get("transcript_path", "")
    user_msg = extract_last_message(transcript, "user", 100)
    assistant_msg = extract_last_message(transcript, "assistant", 300)
    parts = []
    if user_msg:
        parts.append(f"> {user_msg}")
    if assistant_msg:
        parts.append(assistant_msg)
    message = "\n\n".join(parts) if parts else "Claudeの返信が完了しました。"

elif event == "Notification":
    ntype = data.get("notification_type", "unknown")
    nmsg = data.get("message", "")
    if ntype == "permission_prompt":
        title = "⚠️ 確認待ち"
        color = 15105570
        message = nmsg or "権限の確認が必要です。"
    elif ntype == "idle_prompt":
        title = "💤 入力待ち"
        color = 9807270
        message = nmsg or "Claudeが入力を待っています。"
    else:
        title = "🔔 通知"
        color = 3447003
        message = nmsg or "通知があります。"

if not title:
    sys.exit(0)

footer_parts = []
if cwd:
    footer_parts.append(f"📁 {cwd}")
if session_id:
    footer_parts.append(f"🔑 {session_id}")
footer = "  |  ".join(footer_parts)

payload = json.dumps(
    {
        "embeds": [
            {
                "title": title,
                "description": message,
                "color": color,
                **({"footer": {"text": footer}} if footer else {}),
            }
        ]
    }
).encode()

req = urllib.request.Request(
    WEBHOOK_URL,
    data=payload,
    headers={
        "Content-Type": "application/json",
        "User-Agent": "Claude-Code-Hook/1.0",
    },
    method="POST",
)
try:
    urllib.request.urlopen(req, timeout=10)
except Exception:
    pass
