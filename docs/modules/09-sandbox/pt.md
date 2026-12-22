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
title: "Executor Sandbox e ponte Container Runner"
nav_label: "Sandbox"
summary: "Contrato SandboxExecutor com DryRunSandboxExecutor a $0, remoção de segredos env, saída limitada em UTF-8 e runner DO @cloudflare/sandbox."
hero_alt: "Saída de terminal do DryRunSandboxExecutor do A7s Builder validando argv e segredos."
---

O módulo `sandbox` isola comandos com **`SandboxExecutor`**: `DryRunSandboxExecutor` (`$0`) localmente e Durable Object `@cloudflare/sandbox` em produção.

## Fluxo

```mermaid
flowchart LR
  A["Worker"] --> B["validateSandboxCommand"]
  B --> C["DryRun ($0)"]
  B --> D["@cloudflare/sandbox DO"]
```

| Proteção | Padrão | Função |
| --- | --- | --- |
| Apenas arrays `argv` | Máx. `64` args | Proíbe strings shell brutas |
| `timeoutMs` | `15,000 ms` (máx. `60,000 ms`) | Encerra com `proc.kill(9)` |
| Limite de saída | `65,536 B` (máx. `1,048,576 B`) | Corte seguro em UTF-8 |
| Remoção de segredos | Obrigatória | Bloqueia `*_API_KEY`, `*_SECRET`, `*_TOKEN` |

Apontar diretamente para `docker.io/cloudflare/sandbox:latest` não expõe `POST /exec`. Defina `allowedEnvKeys` explicitamente e execute:

```sh
pnpm run test:sandbox
```

> [!WARNING]
> Nunca exponha `/exec` público sem autenticação. O runner (`sandbox/runner-do.example.ts`) deve exigir `SANDBOX_RUNNER_TOKEN`.
