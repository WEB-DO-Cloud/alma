#!/usr/bin/env python3
"""Authenticated private PII detector for ALMA inference payloads."""

from __future__ import annotations

import hashlib
import json
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MODEL_ID = "fastino/gliner2-privacy-filter-PII-multi"
REVISION = "bb79244e189b0b5ae62b0abe00922b5931800864"
LABELS = [
    "person",
    "full_name",
    "first_name",
    "middle_name",
    "last_name",
    "date_of_birth",
    "email",
    "phone_number",
    "address",
    "street_address",
    "city",
    "state_or_region",
    "postal_code",
    "country",
    "government_id",
    "national_id_number",
    "passport_number",
    "drivers_license_number",
    "license_number",
    "tax_id",
    "tax_number",
    "bank_account",
    "account_number",
    "routing_number",
    "iban",
    "payment_card",
    "card_number",
    "card_expiry",
    "card_cvv",
    "username",
    "ip_address",
    "account_id",
    "sensitive_account_id",
    "password",
    "secret",
    "api_key",
    "access_token",
    "recovery_code",
    "sensitive_date",
    "document_date",
    "expiration_date",
    "transaction_date",
]

ROOT = Path(os.environ.get("PRIVACY_MODEL_DIR", "/models"))
TOKEN = os.environ.get("PRIVACY_GATEWAY_TOKEN", "")
HOST = os.environ.get("PRIVACY_GATEWAY_HOST", "0.0.0.0")
PORT = int(os.environ.get("PRIVACY_GATEWAY_PORT", "8088"))
READY = False
MODEL = None
METRICS = {"detect_ok": 0, "detect_fail": 0, "unauthorized": 0}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_weights() -> None:
    checksums = json.loads((Path(__file__).with_name("checksums.json")).read_text())
    if checksums["revision"] != REVISION:
        raise SystemExit("privacy gateway revision mismatch")
    for relative, expected in checksums["files"].items():
        path = ROOT / relative
        if not path.is_file():
            raise SystemExit(f"missing weight file {relative}")
        actual = sha256(path)
        if actual != expected:
            raise SystemExit(f"checksum mismatch for {relative}")


def load_model() -> None:
    global MODEL, READY
    verify_weights()
    from gliner2 import GLiNER2

    MODEL = GLiNER2.from_pretrained(str(ROOT))
    READY = True


def detect(text: str) -> list[dict]:
    if MODEL is None:
        raise RuntimeError("model not ready")
    result = MODEL.extract_entities(
        text,
        LABELS,
        threshold=0.5,
        include_confidence=True,
        include_spans=True,
    )
    entities = []
    raw = result.get("entities", {}) if isinstance(result, dict) else {}
    for label, values in raw.items():
        for value in values:
            if isinstance(value, dict):
                start = int(value.get("start", -1))
                end = int(value.get("end", -1))
                span = text[start:end] if 0 <= start < end <= len(text) else str(value.get("text", ""))
            else:
                span = str(value)
                start = text.find(span)
                end = start + len(span) if start >= 0 else -1
            if start < 0 or end <= start:
                continue
            entities.append({"label": label, "text": span, "start": start, "end": end})
    entities.sort(key=lambda item: item["start"])
    return entities


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:  # noqa: A003
        return

    def _auth(self) -> bool:
        header = self.headers.get("authorization", "")
        if not TOKEN or header != f"Bearer {TOKEN}":
            METRICS["unauthorized"] += 1
            self.send_response(401)
            self.end_headers()
            return False
        return True

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            self._json(200, {"ok": True})
            return
        if self.path == "/ready":
            self._json(200 if READY else 503, {"ready": READY, "revision": REVISION})
            return
        if self.path == "/metrics":
            if not self._auth():
                return
            lines = [
                f"alma_privacy_detect_ok {METRICS['detect_ok']}",
                f"alma_privacy_detect_fail {METRICS['detect_fail']}",
                f"alma_privacy_unauthorized {METRICS['unauthorized']}",
            ]
            body = ("\n".join(lines) + "\n").encode()
            self.send_response(200)
            self.send_header("content-type", "text/plain; version=0.0.4")
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/v1/detect":
            self.send_response(404)
            self.end_headers()
            return
        if not self._auth():
            return
        if not READY:
            METRICS["detect_fail"] += 1
            self._json(503, {"error": "not ready"})
            return
        length = int(self.headers.get("content-length", "0"))
        if length <= 0 or length > 1_000_000:
            METRICS["detect_fail"] += 1
            self._json(400, {"error": "invalid body"})
            return
        try:
            payload = json.loads(self.rfile.read(length))
            text = payload.get("text")
            if not isinstance(text, str):
                raise ValueError("text required")
            started = time.time()
            entities = detect(text)
            METRICS["detect_ok"] += 1
            self._json(200, {"entities": entities, "elapsedMs": int((time.time() - started) * 1000)})
        except Exception:
            METRICS["detect_fail"] += 1
            self._json(500, {"error": "detect failed"})

    def _json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    if not TOKEN:
        raise SystemExit("PRIVACY_GATEWAY_TOKEN is required")
    load_model()
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
