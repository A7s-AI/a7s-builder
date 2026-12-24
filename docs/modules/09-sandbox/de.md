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
| Nur `argv`-Arrays | Max. `64` Argumente / `4096` Zeichen | Rohe Shell-Befehlsstrings sind verboten |
| `DEFAULT_SANDBOX_TIMEOUT_MS` | `15,000 ms` (max. `60,000 ms`) | Beendet überschrittene Prozesse sauber (`proc.kill(9)`) |
| `DEFAULT_SANDBOX_MAX_OUTPUT_BYTES` | `65,536 B` (max. `1,048,576 B`) | UTF-8-sichere Kappung ohne Multi-Byte-Zeichen zu trennen |
| Secret-Bereinigung | Immer aktiv | Sperrt `*_API_KEY`, `*_SECRET`, `*_TOKEN`, `CF_*`, `STRIPE_*`, `DODO_*`, `WAFFO_*`, `BF16_*`, `EVOLINK_*`, `OPENROUTER_*`, `TURNSTILE_*`, `DATABASE_URL` |

## Companion DO Runner (`runner-do.example.ts`)

`--add sandbox` liefert bewusst nur den aufrufseitigen Vertrag (`DryRunSandboxExecutor`, `HttpSandboxExecutor` und `CloudflareContainerSandboxExecutor`) sowie die kommentierte Referenz `sandbox/runner-do.example.ts`:

- Ein direktes Binding auf `docker.io/cloudflare/sandbox:latest` stellt **nicht** automatisch ein öffentliches `POST /exec` bereit.
- In `@cloudflare/sandbox@^1.0.3` verwaltet dein Begleit-`DurableObject` `this.ctx.container`, führt `container.exec(argv, ...)` aus, prüft `SANDBOX_RUNNER_TOKEN` und gibt begrenzte stdout-/stderr-Puffer zurück.
- Stelle niemals eine unauthentifizierte `/exec`-Route öffentlich im Internet bereit.

```sh
pnpm run test:sandbox
```

> [!WARNING]
> Trenne den aufrufenden Worker und den begleitenden Runner-Worker (`sandbox/runner-do.example.ts`) stets durch authentifizierte Bearer-Prüfung mit `SANDBOX_RUNNER_TOKEN` und explizite `allowedEnvKeys`-Allowlists; stelle niemals ein unauthentifiziertes öffentliches `/exec` bereit.
