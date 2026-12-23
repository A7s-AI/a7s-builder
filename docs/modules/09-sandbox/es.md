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
| Solo arrays `argv` | Máx. `64` args / `4096` caracteres | Prohíbe cadenas de comandos shell sin escapar |
| `DEFAULT_SANDBOX_TIMEOUT_MS` | `15,000 ms` (máx. `60,000 ms`) | Detiene procesos vencidos de forma limpia (`proc.kill(9)`) |
| `DEFAULT_SANDBOX_MAX_OUTPUT_BYTES` | `65,536 B` (máx. `1,048,576 B`) | Recorte seguro UTF-8 sin partir caracteres multibyte |
| Limpieza de secretos | Obligatoria | Bloquea `*_API_KEY`, `*_SECRET`, `*_TOKEN`, `CF_*`, `STRIPE_*`, `DODO_*`, `WAFFO_*`, `BF16_*`, `EVOLINK_*`, `OPENROUTER_*`, `TURNSTILE_*`, `DATABASE_URL` |

## Runner DO complementario (`runner-do.example.ts`)

`--add sandbox` incluye intencionadamente solo el contrato del lado llamante (`DryRunSandboxExecutor`, `HttpSandboxExecutor` y `CloudflareContainerSandboxExecutor`) junto con la referencia comentada `sandbox/runner-do.example.ts`:

- Apuntar un binding directamente a `docker.io/cloudflare/sandbox:latest` **no** expone automáticamente un `POST /exec` público.
- En `@cloudflare/sandbox@^1.0.3`, tu `DurableObject` complementario controla `this.ctx.container`, ejecuta `container.exec(argv, ...)`, valida `SANDBOX_RUNNER_TOKEN` y devuelve búferes acotados de stdout/stderr.
- Nunca expongas una ruta `/exec` sin autenticación a internet público.

```sh
pnpm run test:sandbox
```

> [!WARNING]
> Mantén siempre separados el Worker llamador y el Runner complementario (`sandbox/runner-do.example.ts`) mediante verificación Bearer de `SANDBOX_RUNNER_TOKEN` y listas explícitas `allowedEnvKeys`; nunca expongas un `/exec` público sin autenticación.
