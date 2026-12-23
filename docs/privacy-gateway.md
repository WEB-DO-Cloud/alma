# Privacy gateway

ALMA filters outbound inference payloads with `fastino/gliner2-privacy-filter-PII-multi` at revision `bb79244e189b0b5ae62b0abe00922b5931800864`. Weight checksums are in `infra/privacy-gateway/checksums.json`.

The service is a private Compose sidecar (`infra/compose/docker-compose.privacy.yml`). Merge it with a stack file, for example `docker compose -f infra/compose/docker-compose.yml -f infra/compose/docker-compose.privacy.yml`. It listens on the stack network only, requires `PRIVACY_GATEWAY_TOKEN`, and exposes `/health`, `/ready`, `/metrics` and `/v1/detect`.

When `PRIVACY_GATEWAY_URL` and `PRIVACY_GATEWAY_TOKEN` are set, the API and worker replace detected spans with short-lived placeholders scoped to the request, then restore them in the model response. Detector unavailability, timeout, invalid output or a missing required gateway fails the call. Raw PII is not written to logs.

Honcho recall and save use the same filter. Honcho must not call `api.x.ai` or another model host directly; point a self-hosted Honcho LLM and embedding endpoint at this gateway or at the same filtered inference path.

Tests use a fake detector and synthetic ES/FR/EN text, including Dominican names, phones, addresses and IDs. They do not download the model.
