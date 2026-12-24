---
slug: sandbox
order: 90
group: ai_runtime
since: v1.0.0
updated: v1.7.0
install: "pnpm create:starter --target ../my-product --add sandbox --plan"
verify: "pnpm run test:core"
routes: [/api/version]
env_vars: [SANDBOX_RUNNER_TOKEN]
commands: [create:starter, build, test:core, deploy:check]
hero_image: /docs/assets/docs/sandbox/dryrun-terminal.webp
hero_dark_image: null
diagram: /docs/diagrams/sandbox.svg
start_anchor: "#114-agent-sandbox-executor-srcsandboxcontractsts-executorsts"
prev: media-containers
next: analytics-ops
title: "Agent Sandbox Executor & Container Runner Bridge"
nav_label: "Sandbox"
summary: "Caller-side SandboxExecutor contract with $0 DryRunSandboxExecutor locally, env secret stripping, UTF-8 byte-capped output, and @cloudflare/sandbox DO runner."
hero_alt: "Terminal capture of A7s Builder DryRunSandboxExecutor enforcing argv arrays and secret stripping."
---

The `sandbox` module isolates command execution behind a caller-side **`SandboxExecutor` contract** so local development runs at `$0` via `DryRunSandboxExecutor` while production delegates to a companion `@cloudflare/sandbox` Durable Object runner.

## Execution Architecture

```mermaid
flowchart LR
  A["Worker caller"] --> B["validateSandboxCommand"]
  B --> C["DryRunSandboxExecutor ($0)"]
  B --> D["Http / Container Executor"]
  D --> E["@cloudflare/sandbox DO runner"]
```

| Constant / Guard | Default | Purpose |
| --- | --- | --- |
| `argv` array only | Max `64` args / `4096` chars | Raw shell command strings are forbidden |
| `DEFAULT_SANDBOX_TIMEOUT_MS` | `15,000 ms` (max `60,000 ms`) | Kills timed-out processes cleanly (`proc.kill(9)`) |
| `DEFAULT_SANDBOX_MAX_OUTPUT_BYTES` | `65,536 B` (max `1,048,576 B`) | UTF-8-safe truncation without splitting multi-byte chars |
| Secret env stripping | Always enforced | Blocks `*_API_KEY`, `*_SECRET`, `*_TOKEN`, `CF_*`, `STRIPE_*`, `DODO_*`, `WAFFO_*`, `BF16_*`, `EVOLINK_*`, `OPENROUTER_*`, `TURNSTILE_*`, `DATABASE_URL` |

## Companion DO Runner (`runner-do.example.ts`)

`--add sandbox` intentionally ships only the caller-side contract (`DryRunSandboxExecutor`, `HttpSandboxExecutor`, and `CloudflareContainerSandboxExecutor`) plus the commented reference `sandbox/runner-do.example.ts`:

- Pointing a binding directly at `docker.io/cloudflare/sandbox:latest` does **not** automatically expose a public `POST /exec`.
- In `@cloudflare/sandbox@^1.0.3`, your companion `DurableObject` owns `this.ctx.container`, executes `container.exec(argv, ...)`, validates `SANDBOX_RUNNER_TOKEN`, and returns bounded stdout/stderr buffers.
- Never expose an unauthenticated `/exec` route to the public internet.

```sh
pnpm run test:sandbox
```

> [!WARNING]
> Always keep the caller Worker and the companion Runner Worker separated by authenticated Bearer `SANDBOX_RUNNER_TOKEN` verification and explicit `allowedEnvKeys` allowlists.
