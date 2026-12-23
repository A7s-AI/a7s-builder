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
title: "Exécuteur Sandbox et passerelle Container Runner"
nav_label: "Sandbox"
summary: "Contrat SandboxExecutor avec DryRunSandboxExecutor à 0 $, filtrage des secrets env, sortie bornée UTF-8 et runner DO @cloudflare/sandbox."
hero_alt: "Sortie terminal de DryRunSandboxExecutor d’A7s Builder validant argv et secrets."
---

Le module `sandbox` isole les commandes derrière **`SandboxExecutor`** : `DryRunSandboxExecutor` (0 $) en local et runner Durable Object `@cloudflare/sandbox` en production.

## Flux

```mermaid
flowchart LR
  A["Worker"] --> B["validateSandboxCommand"]
  B --> C["DryRun ($0)"]
  B --> D["@cloudflare/sandbox DO"]
```

| Garde | Défaut | Rôle |
| --- | --- | --- |
| Tableaux `argv` seuls | Max. `64` args / `4096` caractères | Interdit les chaînes de commande shell brutes |
| `DEFAULT_SANDBOX_TIMEOUT_MS` | `15,000 ms` (max. `60,000 ms`) | Arrête proprement les processus expirés (`proc.kill(9)`) |
| `DEFAULT_SANDBOX_MAX_OUTPUT_BYTES` | `65,536 B` (max. `1,048,576 B`) | Troncature UTF-8 sûre sans couper de caractère multi-octets |
| Filtrage des secrets | Toujours actif | Bloque `*_API_KEY`, `*_SECRET`, `*_TOKEN`, `CF_*`, `STRIPE_*`, `DODO_*`, `WAFFO_*`, `BF16_*`, `EVOLINK_*`, `OPENROUTER_*`, `TURNSTILE_*`, `DATABASE_URL` |

## Runner DO compagnon (`runner-do.example.ts`)

`--add sandbox` inclut volontairement uniquement le contrat côté appelant (`DryRunSandboxExecutor`, `HttpSandboxExecutor` et `CloudflareContainerSandboxExecutor`) ainsi que la référence commentée `sandbox/runner-do.example.ts` :

- Pointer un binding directement vers `docker.io/cloudflare/sandbox:latest` n’expose **pas** automatiquement de `POST /exec` public.
- Avec `@cloudflare/sandbox@^1.0.3`, votre `DurableObject` compagnon possède `this.ctx.container`, exécute `container.exec(argv, ...)`, vérifie `SANDBOX_RUNNER_TOKEN` et renvoie des tampons stdout/stderr bornés.
- N’exposez jamais une route `/exec` non authentifiée sur l’Internet public.

```sh
pnpm run test:sandbox
```

> [!WARNING]
> Séparez toujours le Worker appelant du Runner compagnon (`sandbox/runner-do.example.ts`) par vérification Bearer de `SANDBOX_RUNNER_TOKEN` et listes blanches explicites `allowedEnvKeys` ; n’exposez jamais `/exec` publiquement sans authentification.
