---
slug: getting-started
order: 10
group: start
since: v1.0.0
updated: v1.4.2
install: "pnpm create:starter --target ../my-product --preset launch-assistant"
verify: "pnpm run test:core"
routes: [/, /studio, /api/version]
env_vars: [DEMO_MODE, MEDIA_LIVE]
commands: [create:starter, dev, build, test:core, deploy:check]
hero_image: /docs/assets/docs/getting-started/hero-en-light.webp
hero_dark_image: /docs/assets/docs/getting-started/hero-en-dark.webp
diagram: /docs/diagrams/getting-started.svg
start_anchor: "#5-step-1-and-2-docker-free-local-preview-cli-reference-and-two-layer-modularity"
prev: null
next: themes-design-md
title: "Primeiros passos: da ideia à prévia local"
nav_label: "Primeiros passos"
summary: "Comece com uma prévia local de $0 sem Docker nem chaves de API, adicione módulos com --add e valide o deploy offline com cf CLI."
hero_alt: "Prévia local de /studio com o campo de descrição do produto e exemplos."
---

Todo projeto com **A7s Builder** começa por uma prévia local gratuita e sem Docker, antes de criar recursos na nuvem ou ativar gateways de pagamento.

## Visão geral do fluxo

```mermaid
flowchart LR
  A["Ideia + start.md"] --> B["--plan simulado"]
  B --> C["Prévia local $0"]
  C --> D["--add módulos"]
  D --> E["deploy:check (cf CLI)"]
  E --> F["Deploy após aprovação"]
```

| Etapa | Comando | Custo | O que acontece |
| --- | --- | --- | --- |
| Plano | `pnpm create:starter --target ../my-product --preset launch-assistant --plan` | $0 | Exibe plano JSON e conflitos sem gravar arquivos |
| Prévia | `pnpm dev` | $0 | Sobe Vite + Worker local em `DEMO_MODE='true'` |
| Expansão | `pnpm create:starter --target ../my-product --add marketing,commerce --plan` | $0 | Adiciona módulos preservando sua `src/routes/index.tsx` |
| Checagem | `pnpm run deploy:check --profile default` | $0 | Valida `cf build`, bindings e nomes de segredos offline |

> [!TIP]
> Execute sempre `--plan` antes de gravar arquivos e confirme que o JSON retornado não traz o campo `conflicts`.

## Pré-requisitos

Confirme que **Node.js 24 LTS+** (compatível com Node 26 LTS) e **pnpm 10.34.5** estão ativos.

Se o Corepack não estiver disponível, como no Node.js 26, use `npm install -g pnpm@10.34.5` no lugar do comando do Corepack abaixo.

```sh
node -v
corepack enable && corepack prepare pnpm@10.34.5 --activate
pnpm -v
```

Docker, chaves de modelos de IA e contas de pagamento **não** são necessários para testar localmente.

## Subir a prévia local ($0)

Clone o repositório MIT, revise o plano, gere o projeto e rode `pnpm dev` (usando a CLI oficial `cf` da Cloudflare):

```sh
git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder
git rev-parse HEAD

pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

O número de arquivos varia conforme a versão. Saída típica de `--plan`:

```json
{
  "project": "my-product-aaed0f92e8c9",
  "source": "5a730e5a1f97175a0a49532f26df26dd74dfa660",
  "modules": ["launch-assistant", "image", "video", "tts", "agent-api", "media", "a7s"],
  "wouldWrite": 360,
  "kept": 0
}
```

> [!NOTE]
> `DEMO_MODE` é derivado automaticamente no build a partir dos módulos instalados e de `site.config.json`. Nunca adicione `demoMode` em `site.config.json`. A geração real (`MEDIA_LIVE='true'`) exige `media`, Commerce ou Owner Studio ativo e `media.enabled: true`.

Abra a URL local exibida e clique em **Use an example → Preview sample** para conferir o clipe de 15 s, pôster, narração, legendas e pacote ZIP. Informe `--name my-product` se quiser fixar o nome do Worker sem sufixo aleatório.

## Adicionar módulos sem sobrescrever a home

O **A7s Builder** separa dez módulos físicos das flags internas do `commerce`:

| Módulo | Recursos adicionados |
| --- | --- |
| `launch-assistant` | Estúdio completo de exemplo com 7 arquivos locais |
| `image`, `video`, `tts` | Modos individuais com arquivos de demonstração |
| `agent-api` | `/agent.md`, REST `/api/v1/media/*` e Streamable HTTP `POST /mcp` |
| `media` | Pipeline real de IA, `/media`, fila D1 e R2 privado |
| `sandbox` | `SandboxExecutor` (simulação `$0` local, live com `@cloudflare/sandbox`) |
| `marketing` | `/landing`, `/pricing`, `/blog`, `/changelog` e `/waitlist` em 8 idiomas |
| `a7s` | Prévia de **A7s Analytics** (`/analytics-preview`) e guia `/admin` |
| `commerce` | Contas, créditos, **Waffo Pancake → Dodo Payments → Stripe** e `/account` |

Para expandir o projeto a partir da pasta `a7s-builder`:

```sh
pnpm create:starter --target ../my-product --add marketing,commerce --plan
pnpm create:starter --target ../my-product --add marketing,commerce
cd ../my-product
pnpm install --frozen-lockfile
```

> [!WARNING]
> Em projetos existentes que **não** foram gerados pelo A7s Builder, rode apenas `--plan`. Nunca sobrescreva outro framework.

O script `scripts/create.mjs` mantém sua `src/routes/index.tsx` intacta e usa `scripts/base-upgrade.mjs` para validar as migrações do Commerce.

## Portões locais e checagem offline

Antes do deploy na Cloudflare, execute estas cinco verificações dentro do projeto gerado:

```sh
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:core
pnpm run deploy:check --profile default
```

`deploy:check` usa `cf@1.0.0` (`cloudflare.config.ts`) para conferir bindings e nomes de segredos offline. Após o deploy aprovado, verifique `GET /api/version`.

## Provedores padrão (sem aprisionamento)

- **Texto**: BF16.ai (patrocinador, API LLM sem censura) ou OpenRouter integrado.
- **Multimodal**: EvoLink (patrocinador, API multimodal acessível) ou adaptador próprio em `ProviderRegistry`.
- **Pagamentos** (ordem recomendada): **Waffo Pancake** (patrocinador, sem empresa e pró-AIGC) → **Dodo Payments** (patrocinador, empresa com menor taxa) → **Stripe**.
- **Análise**: ao publicar, analise o comportamento com **A7s Analytics** para acompanhar funis, crawlers de IA e receita.
