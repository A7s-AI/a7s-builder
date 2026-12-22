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
title: "Ejecutor Sandbox y puente Container Runner"
nav_label: "Sandbox"
summary: "Contrato SandboxExecutor con DryRunSandboxExecutor de $0, filtrado de secretos env, salida acotada en UTF-8 y runner DO @cloudflare/sandbox."
hero_alt: "Salida de terminal de DryRunSandboxExecutor de A7s Builder validando argv y secretos."
---

El módulo `sandbox` aísla la ejecución bajo **`SandboxExecutor`**: en local con `DryRunSandboxExecutor` (`$0`) y en producción con un Durable Object `@cloudflare/sandbox`.

## Flujo

```mermaid
flowchart LR
  A["Worker"] --> B["validateSandboxCommand"]
  B --> C["DryRun ($0)"]
  B --> D["@cloudflare/sandbox DO"]
```

| Protección | Defecto | Función |
| --- | --- | --- |
| Solo arrays `argv` | Máx. `64` args | Prohíbe cadenas shell sin escapar |
| `timeoutMs` | `15,000 ms` (máx. `60,000 ms`) | Termina con `proc.kill(9)` |
| Límite de salida | `65,536 B` (máx. `1,048,576 B`) | Recorte seguro UTF-8 |
| Limpieza de secretos | Obligatoria | Bloquea `*_API_KEY`, `*_SECRET`, `*_TOKEN` |

Apuntar directamente a `docker.io/cloudflare/sandbox:latest` no expone `POST /exec`. Declara `allowedEnvKeys` de forma explícita y ejecuta:

```sh
pnpm run test:sandbox
```

> [!WARNING]
> Nunca expongas un `/exec` público sin autenticación. El runner (`sandbox/runner-do.example.ts`) debe exigir `SANDBOX_RUNNER_TOKEN`.
