# VoiceChat on Verda

This deployment uses NVIDIA's supported NemotronLabs VoiceChat NIM runtime.
It is a single continuous GPU container: Nginx on port `7860` proxies the
OpenAI-Realtime-compatible WebSocket endpoint `/v1/realtime` to VoiceChat on
local port `9000`.

## Verda configuration

- Continuous container, one GPU, one replica, port `7860`, health path `/health`.
- Use an RTX PRO 6000 / Blackwell-class GPU with **at least 80 GB VRAM**.
- Attach a persistent disk of at least **150 GB** at `/data`.
- Set `HF_TOKEN` as a Verda secret (the public model may download without it,
  but storing it lets the service use authenticated Hugging Face downloads).
- Set `TAILSCALE_ENABLE=1`; optionally set `TAILSCALE_AUTHKEY` as a Verda
  secret. Tailscale state persists at `/data/tailscale/tailscaled.state`.

The first boot saves both the full HF checkpoint and generated Triton model
repository:

```text
/data/.cache/huggingface
/data/models/voicechat-hf
/data/models/nemotron-voicechat
/data/tailscale/tailscaled.state
```

It may take 15+ minutes after download to generate the Triton repository.
Later boots validate `.voicechat-ready` and start directly from `/data`.

## GitHub Actions prerequisite

Before the image can build, add the repository Actions secret `NGC_API_KEY`.
The workflow uses it only to pull NVIDIA's required NIM base image from
`nvcr.io`; it is never included in the produced GHCR image.
