# VoiceChat local client

This Vite/React client stays on the development machine and proxies the VoiceChat WebSocket through Tailscale. It is not built into the Verda image.

```bash
cd client/voicechat
cp .env.example .env.local
npm install
npm run dev
```

Open `http://127.0.0.1:5175/`. It proxies `/v1/realtime` to `http://voicechat-live:7860` and streams 24 kHz PCM16 in both directions.
