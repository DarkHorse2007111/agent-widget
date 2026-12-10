#!/bin/bash
# Agent 额度小组件 卸载脚本
LABEL=io.github.eros69991-beep.agentwidget
for P in "$HOME/Library/LaunchAgents/$LABEL.plist" "$HOME/Library/LaunchAgents/com.eros.agentwidget.plist"; do
  launchctl bootout "gui/$(id -u)" "$P" 2>/dev/null || true
  rm -f "$P"
done
pkill -x AgentWidget 2>/dev/null || true
rm -rf "$HOME/Applications/AgentWidget.app"
for f in "$HOME/.claude/settings.json" "$HOME/.gemini/antigravity-cli/settings.json"; do
  [ -f "$f.bak-agent-widget" ] && mv "$f.bak-agent-widget" "$f" && echo "已还原 $f"
done
rm -rf "$HOME/.agent-widget"
echo "已卸载。"
