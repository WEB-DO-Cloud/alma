# ALMA CLI

Chat with your [ALMA](https://alma.invalid) bots and delegate tasks from a terminal or script.

## Install

From the root of a trusted local checkout, run these commands with Node 24.24 and pnpm 12.18.

```sh
pnpm install --frozen-lockfile
pnpm --filter @rakazo/cli build
alias alma="node $PWD/apps/cli/dist/alma.js"
```

## Connect to ALMA

In ALMA, open **Settings → API keys** and create a key. Enter the key
when prompted. If you self-host, replace `https://app.alma.invalid` with your ALMA base URL.

```sh
alma login --url https://app.alma.invalid
alma bots
```

## Chat and delegate tasks

Use a bot's exact name or the ID shown by `alma bots`. The examples use a bot
named `Research`.

```sh
alma chat Research "Summarize this week's release notes"
alma task create Research "Compare these three vendors and report back"
alma task get TASK_ID
alma task wait TASK_ID
alma task send TASK_ID "Include pricing in the comparison"
```

Replace `TASK_ID` with the ID printed by `alma task create`. Add `--wait` to
`task create` or `task send` to wait in the same command. Add `--json` to bot,
chat, or task commands for machine-readable output. For scripts, set
`RAKAZO_URL` and `RAKAZO_API_KEY` to override the saved login.

Run `alma --help` for command options. See the
[ALMA API documentation](https://github.com/WEB-DO-Cloud/alma-clean/blob/main/docs/bot-api.md)
for more on authentication, tasks, and callbacks.
