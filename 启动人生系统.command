#!/bin/zsh
# Finder 双击入口：同时启动 Life OS 前端（5173）和后端（8787）。

set -u

PROJECT_DIR="${0:A:h}"

cd "$PROJECT_DIR" || exit 1

pause_before_exit() {
  print ''
  read -k 1 '?按任意键关闭此窗口…'
  print ''
}

print ''
print 'Life OS 启动器'
print "项目目录：$PROJECT_DIR"
print ''

if ! command -v npm >/dev/null 2>&1; then
  print -u2 '未找到 npm。请先安装 Node.js，再重新双击此文件。'
  pause_before_exit
  exit 1
fi

if [[ ! -d node_modules ]]; then
  print '首次启动：正在安装项目依赖…'
  if ! npm install; then
    print -u2 '依赖安装失败，请检查网络后重试。'
    pause_before_exit
    exit 1
  fi
fi

print '正在检查并启动缺少的服务（已有本项目服务会保留）…'
start_args=()
[[ "${LIFE_OS_NO_OPEN:-0}" != '1' ]] && start_args+=(--open)
# 直接管理Node启动器，避免npm中间进程退出后留下Vite。
node scripts/dev.mjs "${start_args[@]}" &
APP_PID=$!

cleanup() {
  if kill -0 "$APP_PID" 2>/dev/null; then
    kill -TERM "$APP_PID" 2>/dev/null
  fi
}

stop_launcher() {
  cleanup
  exit 130
}

trap stop_launcher INT TERM HUP
trap cleanup EXIT

# Node 启动器有30秒就绪上限；启动成功后常驻，窗口关闭即停止本次服务。
wait "$APP_PID"
app_exit_code=$?
if (( app_exit_code != 0 )); then
  print -u2 '启动失败，请查看上方日志；现有服务没有被关闭。'
fi
pause_before_exit
exit "$app_exit_code"
