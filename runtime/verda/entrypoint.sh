#!/usr/bin/env bash
set -euo pipefail

export HF_HOME="${HF_HOME:-/data/.cache/huggingface}"
export VOICECHAT_CHECKPOINT_DIR="${VOICECHAT_CHECKPOINT_DIR:-/data/models/voicechat-hf}"
export VOICECHAT_MODEL_REPOSITORY="${VOICECHAT_MODEL_REPOSITORY:-/data/models/nemotron-voicechat}"
export PORT="${PORT:-7860}"
export TAILSCALE_STATE_DIR="${TAILSCALE_STATE_DIR:-/data/tailscale}"
mkdir -p "$HF_HOME" "$VOICECHAT_CHECKPOINT_DIR" "$VOICECHAT_MODEL_REPOSITORY" \
  /tmp/nginx/client_body /tmp/nginx/proxy

nginx -c /app/runtime/verda/nginx.conf -g 'daemon off;' &
NGINX_PID=$!

start_tailscale() {
  [[ "${TAILSCALE_ENABLE:-0}" == "1" ]] || return 0
  until [[ -S /tmp/tailscaled.sock ]]; do sleep 1; done
  if [[ -n "${TAILSCALE_AUTHKEY:-}" ]]; then
    tailscale --socket=/tmp/tailscaled.sock up --auth-key="$TAILSCALE_AUTHKEY" --hostname=voicechat-live --accept-dns=false
  else
    echo "[voicechat-tailscale] login link follows; approve it in the intended tailnet"
    tailscale --socket=/tmp/tailscaled.sock up --hostname=voicechat-live --accept-dns=false
  fi
  until TAILSCALE_IP="$(tailscale --socket=/tmp/tailscaled.sock ip -4 2>/dev/null)"; [[ -n "$TAILSCALE_IP" ]]; do sleep 2; done
  echo "[voicechat-tailscale] connected at ${TAILSCALE_IP}:7860"
  tailscale --socket=/tmp/tailscaled.sock serve --http=7860 http://127.0.0.1:7860
}

if [[ "${TAILSCALE_ENABLE:-0}" == "1" ]]; then
  mkdir -p "$TAILSCALE_STATE_DIR"
  tailscaled --state="$TAILSCALE_STATE_DIR/tailscaled.state" --socket=/tmp/tailscaled.sock --tun=userspace-networking &
  TAILSCALED_PID=$!
  start_tailscale &
  TAILSCALE_CONFIG_PID=$!
fi

cleanup() {
  for pid in "${VOICECHAT_PID:-}" "${TAILSCALED_PID:-}" "${TAILSCALE_CONFIG_PID:-}" "$NGINX_PID"; do
    [[ -n "$pid" ]] && kill "$pid" 2>/dev/null || true
  done
  wait || true
}
trap cleanup TERM INT EXIT

# Nginx and optional Tailscale are live before this potentially long first boot.
python3 /app/runtime/verda/bootstrap_model.py

export NIM_HTTP_API_PORT=9000
/s2s/run_s2s_server.sh &
VOICECHAT_PID=$!

wait -n "$VOICECHAT_PID" "$NGINX_PID"
STATUS=$?
trap - EXIT
cleanup
exit "$STATUS"
