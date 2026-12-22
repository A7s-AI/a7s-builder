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
| Tableaux `argv` seuls | Max. `64` args | Interdit les chaînes shell brutes |
| `timeoutMs` | `15,000 ms` (max. `60,000 ms`) | Arrêt via `proc.kill(9)` |
| Plafond de sortie | `65,536 B` (max. `1,048,576 B`) | Troncature UTF-8 sûre |
| Filtrage des secrets | Toujours actif | Bloque `*_API_KEY`, `*_SECRET`, `*_TOKEN` |

Pointer directement vers `docker.io/cloudflare/sandbox:latest` n’expose pas `POST /exec`. Définissez `allowedEnvKeys` explicitement puis lancez :

```sh
pnpm run test:sandbox
```

> [!WARNING]
> N’exposez jamais `/exec` publiquement sans authentification. Le runner (`sandbox/runner-do.example.ts`) doit vérifier `SANDBOX_RUNNER_TOKEN`.
