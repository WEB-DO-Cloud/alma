# ALMA deviations from Rakazo

This fork starts from [Rakazo](https://github.com/elie222/rakazo) at `a5dc969b830e3d12cd52984c033cea19dd295067`. LICENSE and NOTICE stay. Internal package names, IPC, native module names and wire fields stay compatible where a rename would break stored data.

## Intentional product deviations

- User-facing surfaces say **ALMA**. Launcher icons are the silver ALMA wordmark on navy. The website favicon is the white star. Sign-in, sign-up and other auth screens show that same ALMA icon. Onboarding and marketing job illustrations use the ALMA star.
- Standard clients hide Models, Memory, Voice, Skills, Bot templates, Labs and Changelog. General settings hide Bot style, App icon, Stream replies, Model picker in chat and AI data sharing. Consent and withdrawal stay on the existing account path.
- Standard clients also hide Approvals, Server, Usage, Credits and Send feedback. Auto approval stays the default underneath. Users stay on `app.alma.com.do`. Rate ALMA appears only on iOS and Android and opens the App Store (`id6829162072`) or Google Play (`do.alma.app`) listing. Empty settings cards are omitted when those rows were their only contents.
- Billing hides the Computer hours card (`Computer hours left`, `Resets`, `Hours by computer` and its detail) and the Credits / Available credits section. Plan, Renews and Invite friends stay visible.
- Chat notification choices are hidden. Notifications stay on by default, subject to the OS permission prompt.
- The whole Chat section is hidden in General and its choices are fixed, ignoring saved values: Send with Enter is on, Show tool activity and thinking is off, Load web images automatically is on, and Open links without asking is on (unsafe URL protocols such as `javascript:` stay blocked). Settings search, command palette, menus and shortcuts omit those toggles, and mobile hardware keyboards send with Enter while the on-screen return key keeps inserting newlines.
- Mail, Calendar and Lists/Collections are on for every account. General preferences hide Appearance, Sidebar density and Lists in sidebar, and remove them from settings search and the command palette: clients on web, desktop, Exact and mobile follow the OS light/dark theme including live changes (with Exact resetting its native color scheme to system), use the compact sidebar, and show Lists in the sidebar by default, ignoring saved values. `ALMA_LABS_OPT_IN=true` restores the upstream Labs opt-in. Short texts are now a default-true account preference for new bots, with the choice hidden.
- Organization settings hide the Policies, Models and Integrations rows and subpages on web, desktop, Exact and mobile. Direct links to those subpages fall back to Organization, which keeps Name, Members and the shared vault/logins visible. Existing policy, model and integration data and behavior stay unchanged.
- The product model is shown as **ALMAv1.0**, an AI assistant built for the Dominican Republic. Chat, messaging, voice and bot settings use that public name. Managed ALMA deployments omit model and thinking-level switching. Inference uses `deepseek-ai/deepseek-v4.1-flash-1214` at `https://api.eu.munito.ai/inference/v1`. Model ids must not carry an `@eu` suffix. There is no automatic fallback provider or region.
- Display currency is DOP for a trusted Dominican Republic country signal (`cf-ipcountry` or `ALMA_COUNTRY_HEADER`) and USD otherwise. USD amounts are converted with `ALMA_USD_DOP_RATE`; they are never relabeled as DOP.
- Model turns carry a Dominican Republic context layer: official-source routing for regulated questions, local conventions when the account time zone or locale is Dominican, and deterministic RNC, cédula, NCF, payroll and holiday helpers. The layer never assumes every user is in the Dominican Republic.
- Outbound inference, embeddings and Honcho payloads go through the private GLiNER2 privacy gateway. The backend fails closed when the detector is missing, times out or returns invalid output.
- Honcho workspaces are isolated per organization and Space. A configured workspace id that would cross tenants is ignored.
- WhatsApp Business accounts are configured under Settings → Messaging, not Integrations. Each account is an official Cloud API connection paired to one bot. Linked-device/Baileys transport stays off until Meta terms are reviewed and recorded.
- Messaging settings hide Linq, Telegram and Feishu. Users see WhatsApp Business, WhatsApp linked devices, Slack and Microsoft Teams. The operator placeholder lists only remaining server chat apps, and is omitted when none remain.
- Production deploy, OTA and store publishing stay gated (`if: ${{ false }}` or operator holds) until signing and cutover are approved.
- Every bot ships the built-in `seo-aeo-geo-audit` skill. When asked to generate, run, re-run or compare an SEO, AEO or GEO audit report, or a website or AI search visibility audit, the bot reads that skill and follows its read-only audit procedure.
- Web and desktop never show the periodic GitHub star prompt after sending messages. Desktop hosts the web UI. Mobile has no equivalent prompt. Store rating on iOS and Android stays.

## Still-applicable exceptions

- Exact remains alpha (`do.alma.exact.alpha`) and is not a store identity.
- Review workflows produce unsigned or test-signed artifacts only.
- Upstream architecture, migrations compatibility and self-host compose layout stay in place unless a listed deviation requires a change.
- Historical screenshots, third-party examples and legal attribution may still name Rakazo.

## Remaining cutover items

These need the physical Mac mini, store accounts or production credentials. They are not done by this source change:

- Signing keys, EAS counters, Play/App Store fingerprints and watch profiles (`docs/native-identity.md`).
- Production Munito key, privacy-gateway token and WhatsApp Business credentials.
- Native Apple Silicon execution of review DMGs when that runner is available.
- Enabling `PRODUCTION_DEPLOY_ENABLED`, `ALMA_OTA_ENABLED` or store publish flags.
