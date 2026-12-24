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
| Apenas arrays `argv` | Máx. `64` args / `4096` caracteres | Proíbe strings de comando shell brutas |
| `DEFAULT_SANDBOX_TIMEOUT_MS` | `15,000 ms` (máx. `60,000 ms`) | Encerra processos expirados com segurança (`proc.kill(9)`) |
| `DEFAULT_SANDBOX_MAX_OUTPUT_BYTES` | `65,536 B` (máx. `1,048,576 B`) | Corte seguro em UTF-8 sem dividir caracteres multibyte |
| Remoção de segredos | Obrigatória | Bloqueia `*_API_KEY`, `*_SECRET`, `*_TOKEN`, `CF_*`, `STRIPE_*`, `DODO_*`, `WAFFO_*`, `BF16_*`, `EVOLINK_*`, `OPENROUTER_*`, `TURNSTILE_*`, `DATABASE_URL` |

## Runner DO complementar (`runner-do.example.ts`)

`--add sandbox` entrega intencionalmente apenas o contrato do lado chamador (`DryRunSandboxExecutor`, `HttpSandboxExecutor` e `CloudflareContainerSandboxExecutor`) mais a referência comentada `sandbox/runner-do.example.ts`:

- Apontar um binding diretamente para `docker.io/cloudflare/sandbox:latest` **não** expõe automaticamente um `POST /exec` público.
- Em `@cloudflare/sandbox@^1.0.3`, o seu `DurableObject` complementar gerencia `this.ctx.container`, executa `container.exec(argv, ...)`, valida `SANDBOX_RUNNER_TOKEN` e devolve buffers limitados de stdout/stderr.
- Nunca exponha uma rota `/exec` sem autenticação para a internet pública.

```sh
pnpm run test:sandbox
```

> [!WARNING]
> Mantenha sempre o Worker chamador e o Runner complementar (`sandbox/runner-do.example.ts`) separados por verificação Bearer de `SANDBOX_RUNNER_TOKEN` e listas explícitas `allowedEnvKeys`; nunca exponha `/exec` público sem autenticação.
