"""Build and validate a persistent VoiceChat Triton model repository."""

from __future__ import annotations

import os
import shutil
import subprocess
import time
import traceback
import uuid
from pathlib import Path

from huggingface_hub import snapshot_download


MODEL_REPO = os.environ.get("HF_MODEL_REPO", "nvidia/NVIDIA-NemotronLabs-VoiceChat-11B")
CHECKPOINT_DIR = Path(os.environ.get("VOICECHAT_CHECKPOINT_DIR", "/data/models/voicechat-hf"))
TRITON_REPO = Path(os.environ.get("VOICECHAT_MODEL_REPOSITORY", "/data/models/nemotron-voicechat"))
MARKER = ".voicechat-ready"
LOCK_DIR = TRITON_REPO.parent / ".voicechat-bootstrap.lock"
REQUIRED_CHECKPOINT_FILES = ("config.json", "model.safetensors", "rnnt_tokenizer/tokenizer.model")


def log(message: str) -> None:
    print(f"[voicechat-bootstrap {time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}] {message}", flush=True)


def checkpoint_ready(path: Path) -> bool:
    return all((path / item).is_file() for item in REQUIRED_CHECKPOINT_FILES)


def repository_ready(path: Path) -> bool:
    return (path / MARKER).is_file() and any(path.rglob("config.pbtxt"))


def acquire_lock() -> None:
    while True:
        try:
            LOCK_DIR.mkdir()
            return
        except FileExistsError:
            if repository_ready(TRITON_REPO):
                return
            log("another replica is populating the persistent /data model cache; waiting")
            time.sleep(5)


def download_checkpoint() -> None:
    if checkpoint_ready(CHECKPOINT_DIR):
        log(f"Hugging Face checkpoint already cached at {CHECKPOINT_DIR}")
        return

    staging = CHECKPOINT_DIR.parent / f".voicechat-hf-staging-{uuid.uuid4().hex}"
    try:
        log(f"downloading full checkpoint from {MODEL_REPO}")
        snapshot_download(
            repo_id=MODEL_REPO,
            local_dir=staging,
            token=os.environ.get("HF_TOKEN") or None,
        )
        if not checkpoint_ready(staging):
            missing = [item for item in REQUIRED_CHECKPOINT_FILES if not (staging / item).is_file()]
            raise RuntimeError(f"incomplete VoiceChat checkpoint: {missing}")
        if CHECKPOINT_DIR.exists():
            shutil.rmtree(CHECKPOINT_DIR)
        staging.replace(CHECKPOINT_DIR)
        log(f"checkpoint committed at {CHECKPOINT_DIR}")
    finally:
        shutil.rmtree(staging, ignore_errors=True)


def generate_triton_repository() -> None:
    if repository_ready(TRITON_REPO):
        log(f"Triton repository already ready at {TRITON_REPO}; skipping conversion")
        return

    # NVIDIA's supported converter writes /data/models/nemotron-voicechat.
    # Remove only an explicitly incomplete output, then mark it ready only after
    # the converter returns successfully and Triton config files exist.
    if TRITON_REPO.exists():
        log(f"removing incomplete model repository at {TRITON_REPO}")
        shutil.rmtree(TRITON_REPO)
    log("generating persistent Triton model repository; this can take about 15 minutes")
    environment = os.environ.copy()
    environment["NEMO_CHECKPOINT_PATH"] = str(CHECKPOINT_DIR)
    subprocess.run(["/s2s/deploy_s2s_model.sh"], check=True, env=environment)
    if not any(TRITON_REPO.rglob("config.pbtxt")):
        raise RuntimeError(f"converter completed without a valid Triton repository at {TRITON_REPO}")
    (TRITON_REPO / MARKER).write_text("ready\n", encoding="utf-8")
    log(f"Triton repository committed at {TRITON_REPO}")


def main() -> None:
    CHECKPOINT_DIR.parent.mkdir(parents=True, exist_ok=True)
    if repository_ready(TRITON_REPO):
        log("persistent VoiceChat model repository is ready")
        return
    acquire_lock()
    try:
        if repository_ready(TRITON_REPO):
            return
        download_checkpoint()
        generate_triton_repository()
    except Exception:
        log(f"bootstrap failed:\n{traceback.format_exc()}")
        raise
    finally:
        shutil.rmtree(LOCK_DIR, ignore_errors=True)


if __name__ == "__main__":
    main()
