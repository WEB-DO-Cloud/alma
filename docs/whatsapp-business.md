# WhatsApp Business

WhatsApp is configured under **Settings → Messaging**, not Integrations.

Each organization Space can connect more than one official WhatsApp Business Cloud API account. Each account stores encrypted credentials, pairs to one ALMA bot, and has its own webhook:

`/api/v1/messaging/webhook/whatsapp-business/<installationId>`

Configure, reconnect and revoke stay on that Messaging page. The deployment-wide Cloud API adapter remains available for an operator-owned number.

## Terms

Meta’s WhatsApp Business terms and AI Provider policy still apply. A general-purpose assistant is not automatically eligible in every country. See `docs/hosted-whatsapp-launch.md`.

Linked-device or Baileys transport is **not enabled**. Do not turn it on until the current WhatsApp and Meta terms have been reviewed and the decision is recorded. Tests use synthetic fixtures only.

Inference for WhatsApp turns uses the same privacy gateway as in-app chat.
