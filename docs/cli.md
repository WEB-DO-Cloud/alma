# CLI

The ALMA CLI lets you chat with bots and delegate tasks from your terminal.

## Install

From the root of a trusted local checkout, run these commands with Node 24.24 and pnpm 12.18.

```sh
pnpm install --frozen-lockfile
pnpm --filter @rakazo/cli build
alias alma="node $PWD/apps/cli/dist/alma.js"
```

## Sign in

[Create an API key](./bot-api.md#api-keys), then enter it when prompted. The CLI saves
your URL and key. If you self-host, replace `https://app.alma.invalid` with your ALMA base URL.

```sh
alma login --url https://app.alma.invalid
alma bots
```

## Chat and run tasks

Replace `Research` with a bot name or ID from `alma bots`.

```sh
alma chat Research "What changed on our pricing page this week?"
alma task create Research "Watch for new model releases and report daily" --wait
alma task wait TASK_ID
alma task send TASK_ID "Yes, post it"
```

Replace `TASK_ID` with the ID returned by `alma task create`.

`RAKAZO_URL` and `RAKAZO_API_KEY` override the saved login. Add `--json` for machine-readable
output.

## Build from source

From a checkout of the repository, run:

```sh
pnpm install
pnpm --filter @rakazo/cli build
alias alma="node $PWD/apps/cli/dist/alma.js"
```
