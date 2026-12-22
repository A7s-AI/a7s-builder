---
slug: sandbox
order: 90
group: ai_runtime
since: v1.0.0
updated: v1.3.0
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
title: "Sandbox-Executor & Container-Runner-Brücke"
nav_label: "Sandbox"
summary: "Aufrufseitiger SandboxExecutor-Vertrag mit $0 DryRunSandboxExecutor, Env-Bereinigung, UTF-8-Output-Limit und @cloudflare/sandbox DO-Runner."
hero_alt: "Terminalausgabe des A7s Builder DryRunSandboxExecutor mit argv- und Secret-Prüfung."
---

Das Modul `sandbox` kapselt Befehle hinter dem **`SandboxExecutor`-Vertrag**: lokal kostenfrei über `DryRunSandboxExecutor`, produktiv über einen `@cloudflare/sandbox` Durable-Object-Runner.

## Ablauf

```mermaid
flowchart LR
  A["Worker"] --> B["validateSandboxCommand"]
  B --> C["DryRun ($0)"]
  B --> D["@cloudflare/sandbox DO"]
```

| Schutz | Standard | Zweck |
| --- | --- | --- |
| Nur `argv`-Arrays | Max. `64` Argumente | Keine rohen Shell-Strings |
| `timeoutMs` | `15,000 ms` (max. `60,000 ms`) | Stoppt mit `proc.kill(9)` |
| Ausgabe-Limit | `65,536 B` (max. `1,048,576 B`) | UTF-8-sichere Kappung |
| Secret-Bereinigung | Immer aktiv | Sperrt `*_API_KEY`, `*_SECRET`, `*_TOKEN` |

Ein direktes Binding auf `docker.io/cloudflare/sandbox:latest` öffnet noch kein `POST /exec`. Definiere `allowedEnvKeys` explizit und prüfe das Modul:

```sh
pnpm run test:sandbox
```

> [!WARNING]
> Stelle niemals ein unauthentifiziertes öffentliches `/exec` bereit. Der Runner (`sandbox/runner-do.example.ts`) muss `SANDBOX_RUNNER_TOKEN` prüfen.
