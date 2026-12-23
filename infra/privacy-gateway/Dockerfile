# syntax=docker/dockerfile:1.7
# CPU image for linux/amd64 and linux/arm64 (Apple Silicon hosts via Docker).
FROM python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PRIVACY_MODEL_DIR=/models \
    HF_HUB_DISABLE_TELEMETRY=1

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /opt/privacy
COPY checksums.json server.py ./

ARG MODEL_ID=fastino/gliner2-privacy-filter-PII-multi
ARG MODEL_REVISION=bb79244e189b0b5ae62b0abe00922b5931800864

RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu && \
    pip install --no-cache-dir gliner2 huggingface_hub && \
    python - <<'PY'
from huggingface_hub import snapshot_download
snapshot_download(
    repo_id="fastino/gliner2-privacy-filter-PII-multi",
    revision="bb79244e189b0b5ae62b0abe00922b5931800864",
    local_dir="/models",
)
PY
RUN python - <<'PY'
import hashlib, json
from pathlib import Path
checksums = json.loads(Path("/opt/privacy/checksums.json").read_text())
root = Path("/models")
for relative, expected in checksums["files"].items():
    digest = hashlib.sha256((root / relative).read_bytes()).hexdigest()
    if digest != expected:
        raise SystemExit(f"checksum mismatch for {relative}")
print("privacy gateway weights verified", checksums["revision"])
PY

RUN useradd --create-home --uid 10001 privacy
USER privacy
EXPOSE 8088
HEALTHCHECK --interval=15s --timeout=5s --retries=8 CMD curl -fsS http://127.0.0.1:8088/health || exit 1
CMD ["python", "/opt/privacy/server.py"]
