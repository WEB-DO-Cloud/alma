# WhatsApp Business

WhatsApp is configured under **Settings → Messaging**, not Integrations.

Each organization Space can connect more than one official WhatsApp Business Cloud API account. Each account stores encrypted credentials, pairs to one ALMA bot, and has its own webhook:

`/api/v1/messaging/webhook/whatsapp-business/<installationId>`

Configure, reconnect and revoke stay on that Messaging page. The deployment-wide Cloud API adapter remains available for an operator-owned number.

## Terms

Meta’s WhatsApp Business terms and AI Provider policy still apply. A general-purpose assistant is not automatically eligible in every country. See `docs/hosted-whatsapp-launch.md`.

Linked-device or Baileys transport is **not enabled**. Do not turn it on until the current WhatsApp and Meta terms have been reviewed and the decision is recorded. Tests use synthetic fixtures only.

Inference for WhatsApp turns uses the same privacy gateway as in-app chat when
that gateway is configured.

## Linked-device QR pilot (Baileys)

A separate, **off-by-default** linked-device broker is available in
`infra/whatsapp-linked`. It does not replace or change Cloud API accounts.
It uses Baileys 7.3.0, an unofficial linked-device library, not an authorized
WhatsApp Business Platform provider. Do not use it to circumvent WhatsApp's
terms, account restrictions or market restrictions. An operator must establish
and record explicit provider/account/market authorization before enabling it.
Pairing accepts Dominican Republic numbers in E.164 form with area codes
`+1809`, `+1829` and `+1849`. Other `+1` area codes stay blocked. The
Dominican Republic is not in the published AI-provider eligibility list
reviewed on 2026-12-23. A successful QR scan is not evidence of permission.
See [Meta's AI-provider policy](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/ai-providers)
and [Baileys upstream](https://github.com/WhiskeySockets/Baileys).

### Configuration

The web/desktop settings show **WhatsApp linked devices** under Messaging.
An organization owner, admin or Space owner enables Private QR pairing for
their organization, then chooses a bot they own and enters the WhatsApp number.
Supporting organizations approve and store that enablement in the database;
no `.env` edit or container restart is needed. Plain members cannot enable or
pair it. A shared bot owned by the organization can also be paired: every
installation, broker session, chat, message and WhatsApp tool stays scoped to
that organization, Space and bot. Existing shared chats remain visible to the
bot's owner. Pairing can keep the original one-to-one rule (one approved contact
number) or use all-contacts mode (`recipient: "*"`) so every contact who
messages that linked account reaches the bot. The broker generates a short-lived
QR code to scan in WhatsApp → Linked devices. Refresh status after scanning;
reconnect on a transient outage. Multiple linked numbers each use an independent
installation and a distinct bot owned by the installing manager: the existing
single-identity-per-bot/user constraint prevents cross-account reply fan-out.
To change bots, revoke the installation and pair a new one. Mobile lists the
connections and directs setup/management to web or desktop. Exact also provides
QR pairing, status, reconnect and revoke under Settings → Messaging.
Draft-only keeps automatic replies in ALMA. The bot proposes a WhatsApp
reply on an approval card; nothing is sent until the owner presses Send.
An approved send still goes out when draft-only is on. WhatsApp Cloud API
accounts can use the same approval card to reply in the current chat.

When a WhatsApp Business installation has `draftOnly` enabled, every route on
that installation, including the default bot and future routes, stores replies
as drafts. Each draft appears in the corresponding bot's chat, where a person
can edit and send it or discard it. The transport refuses unapproved replies.

The deployment operator enables the broker with
`ALMA_WHATSAPP_LINKED_ENABLED=true` plus the broker URL, tokens and authorization
reference. It does **not** require `PRIVACY_GATEWAY_REQUIRED=true`. When a
deployment already requires the privacy gateway for inference, keep that
setting; pairing continues to work beside it. `ALMA_WHATSAPP_LINKED_APPROVED_PAIRS`
remains an optional operator override for an exact user/Space/phone pair, such
as an existing Personal Space installation.

Configure the following **only in the API, worker and separately operated
broker's protected environment**, never in a client or checked-in .env:

| Variable                                 | Purpose                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ALMA_WHATSAPP_LINKED_ENABLED`           | Must be `true`; default off                                                                                                                                                                                                                                                                                                                                                                           |
| `ALMA_WHATSAPP_LINKED_AUTHORIZATION_REF` | Documented provider/account and market approval reference                                                                                                                                                                                                                                                                                                                                             |
| `ALMA_WHATSAPP_LINKED_APPROVED_PAIRS`    | Optional JSON array overriding the database approval for exact linked numbers, ALMA user and Space IDs. One-to-one example: `[{"business":"+33123456789","recipient":"+33612345678","userId":"EXAMPLE_USER","spaceId":"EXAMPLE_SPACE"}]`. All-contacts example: `[{"business":"+33627993951","recipient":"*","userId":"EXAMPLE_USER","spaceId":"EXAMPLE_SPACE"}]` (fictional, not authorized numbers) |
| `ALMA_WHATSAPP_LINKED_GATEWAY_URL`       | Broker origin for API and worker. HTTPS, or HTTP on a Compose service name such as `http://whatsapp-linked:4318`                                                                                                                                                                                                                                                                                      |
| `ALMA_WHATSAPP_LINKED_GATEWAY_TOKEN`     | Independently generated >=32-character bearer token                                                                                                                                                                                                                                                                                                                                                   |
| `ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET`    | Separate >=32-character callback HMAC secret                                                                                                                                                                                                                                                                                                                                                          |
| `ALMA_WHATSAPP_LINKED_CALLBACK_ORIGIN`   | Fixed ALMA API origin for broker callbacks. HTTPS in production, or HTTP on a Compose service name such as `http://api:3100`                                                                                                                                                                                                                                                                          |
| `ALMA_WHATSAPP_LINKED_STORAGE_DIR`       | Dedicated encrypted persistent directory (broker only)                                                                                                                                                                                                                                                                                                                                                |
| `ALMA_WHATSAPP_LINKED_STORAGE_KEY`       | Random 32-byte base64 AES key (broker only, back up separately)                                                                                                                                                                                                                                                                                                                                       |
| `ALMA_WHATSAPP_LINKED_PORT`              | Listen port, default 4318                                                                                                                                                                                                                                                                                                                                                                             |
| `ALMA_WHATSAPP_LINKED_BIND`              | Listen address. Default `127.0.0.1`; the container image sets `0.0.0.0`                                                                                                                                                                                                                                                                                                                               |

GitHub Actions publishes `ghcr.io/web-do-cloud/alma/whatsapp-linked` from
`infra/whatsapp-linked/Dockerfile`. Merge
`infra/compose/docker-compose.whatsapp-linked.yml` with the stack file to run
that image on the private Compose network. Do not publish port 4318.

Run `npm ci --ignore-scripts`, `npm audit --omit=dev --audit-level=high`
and `npm test` in the standalone broker directory. After explicit approval
only, the operator can run `npm start` under a dedicated service identity
with a private reverse proxy (not a public ingress). Allow its fixed
ALMA callback endpoint; do not proxy arbitrary destination URLs. One broker
process per encrypted data directory: the exclusive lock prevents duplicate
WhatsApp sessions; after a crash verify the old process is gone before removing
a stale lock. A process restart requires manual reconnect. No socket starts
until an authorized pairing/reconnect call.

The broker accepts only new, text-only DMs, confirms that the linked account
phone matches the approved number, ignores history, groups, media, WhatsApp
status broadcasts and own messages, and reserves message IDs and outbound
idempotency keys before delivery. One-to-one pairs still accept only the
approved contact. All-contacts pairs accept any contact on that account,
keep the sender phone and display name, and send each reply only to the
contact whose inbound message started it.
Ambiguous outcomes are not automatically resent. ALMA verifies the signed
callback, generation, owner, Space, bot and sender; no external identity is
auto-provisioned. Organization enablement can be withdrawn in ALMA without a
broker restart; existing local installations stop loading immediately and the
owner can still revoke them. Reply delivery uses the normal ALMA chat path, with a
24-hour reply window. When the privacy gateway is configured, inference still
uses it. Perform sensitive approvals in ALMA,
not via linked-device owner commands. No unsolicited campaigns, broadcasts
or arbitrary customer access. The linked-device broker keeps no WhatsApp
history sync. It stores a bounded recent-chat log in the encrypted session:
at most 50 chats and 40 messages per chat, recorded from inbound text and
approved sends after linking. `list_whatsapp_chats` and `read_whatsapp_chat`
read that log and need no approval. Pairing stores the linked account number
as `ownerAddress`. QR codes are transient; Signal credentials
are encrypted separately for each installation. If remote logout cannot be
confirmed, ALMA still removes its local connection; unlink that device in
WhatsApp Business manually.

**Release gates:** validate operator eligibility, broker isolation, real QR
pairing and revocation on an approved test account, privacy-gateway failure,
cross-Space access, duplicated callbacks, restart recovery, actual WhatsApp
reply delivery, and UI on each client before production use. The automated
tests are synthetic; they do not establish a live account or platform approval.
