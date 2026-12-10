#!/bin/bash
# 只用命令行工具编译，不需要 Xcode
set -e
cd "$(dirname "$0")"
APP=build/AgentWidget.app
rm -rf build && mkdir -p "$APP/Contents/MacOS"
cp Info.plist "$APP/Contents/"
swiftc -O -swift-version 5 Sources/main.swift -o "$APP/Contents/MacOS/AgentWidget"
codesign --force --sign - "$APP" >/dev/null 2>&1 || true
echo "编译完成：$APP"
