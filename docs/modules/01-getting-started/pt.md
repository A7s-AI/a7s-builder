---
slug: getting-started
order: 10
group: start
since: v1.0.0
updated: v1.8.0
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

## Visão geral do fluxo e custos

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

Em produção, o Cloudflare Workers Paid começa em US$ 5/mês (com franquia base incluída); o uso de APIs de modelos de IA e o excedente são cobrados à parte.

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

Baixe o código-fonte MIT, revise o plano, gere o projeto e rode `pnpm dev` (usando a CLI oficial `cf` da Cloudflare). O primeiro comando baixa o mesmo conteúdo da tag pública, em um arquivo pequeno. Para usar só o GitHub, rode apenas a parte depois de `||`:

```sh
curl -fL --connect-timeout 15 -m 180 --retry 1 --retry-max-time 30 -o a7s-builder.tgz https://builder.a7s.ai/download/a7s-builder-latest.tar.gz && tar -xzf a7s-builder.tgz || git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder

pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

O número de arquivos varia conforme a versão. Saída típica de `--plan`:

```json
{
  "project": "my-product-<random>",
  "source": "5a730e5a1f97175a0a49532f26df26dd74dfa660",
  "modules": ["launch-assistant", "image", "video", "tts", "agent-api", "media", "a7s"],
  "wouldWrite": 404,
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

## Colocar no ar na sua conta Cloudflare

Com a prévia local e as verificações aprovadas, autentique um perfil da CLI oficial `cf` (`cf@1.0.0`) restrito a uma única conta, rode a checagem remota somente leitura e só publique depois de revisar recursos e custos:

```sh
pnpm exec cf auth login --profile default
pnpm exec cf auth whoami --profile default --json
node scripts/deploy.mjs --profile default --discover-url
pnpm run deploy --profile default --remote-check --url "$ORIGIN" --secrets-file "$SECRET_FILE"
pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE"
```

Mantenha os segredos em um arquivo JSON `0600` fora do projeto, adicione `--create-missing --apply-migrations` apenas na primeira criação aprovada de banco ou mídia real e confirme `GET /api/version` no ar. Os guias completos ficam em [template/cloudflare.md](https://github.com/A7s-AI/a7s-builder/blob/main/template/cloudflare.md) e [docs/INSTALLATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/INSTALLATION.md).

## Usar seu próprio domínio

Com o Worker publicado e o domínio ativo na mesma conta Cloudflare (usando DNS da Cloudflare), vincule seu endereço personalizado pelo [Cloudflare Dashboard](https://dash.cloudflare.com/) sem configurar registros DNS manualmente:

1. Abra **Workers & Pages**, selecione o Worker implantado e acesse **Settings** → **Domains & Routes**.
2. Clique em **+ Add**, escolha **Custom Domain**, informe o hostname completo (por exemplo `app.example.com`) e confirme em **Add Custom Domain**. Se o hostname já tiver um registro `CNAME`, não será possível adicionar o domínio personalizado; antes de migrar um site antigo, confirme a janela de virada e a finalidade do registro existente antes de remover o `CNAME` conflitante.
3. A Cloudflare cria o registro DNS e emite o certificado SSL/TLS automaticamente; a emissão do certificado leva algum tempo até o tráfego HTTPS ficar ativo (veja [Cloudflare Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)).
4. Se Commerce ou callbacks de mídia real estiverem ativos, atualize `STARTER_COMMERCE_ORIGIN` e `seo.siteUrl` para o novo domínio `https://` e revalide `GET /api/version`.

## Erros de deploy e site fora do ar

Se a instalação, o deploy ou o acesso ao site publicado falharem, verifique estes três pontos na ordem:

- **Falha na instalação ou build local (`pnpm install`, `cf build`)**: confirme Node.js 24+ (`node -v`) e pnpm `10.34.5` (`pnpm -v`) e rode `pnpm run deploy:check --profile default` para ver bindings ou segredos ausentes.
- **Erro de deploy ou login na Cloudflare**: confira a conta com `pnpm exec cf auth whoami --profile default --json`, repita `--remote-check` e verifique o erro no terminal junto com **Workers & Pages → Logs** no Cloudflare Dashboard.
- **Site fora do ar após publicar**: acesse `GET /api/version` para checar se o Worker responde, revise em **Domains & Routes** o status do certificado ou eventual `CNAME` conflitante e valide `STARTER_COMMERCE_ORIGIN` e os segredos obrigatórios.
- **Porta em uso (`EADDRINUSE`) e tabela ausente (`no such table`)**: use `pnpm dev -- --port <porta>` quando a porta local estiver ocupada (conflitos na 9229 trocam apenas a porta de depuração mantendo o banco local). Em `no such table`, confirme que as migrações foram aplicadas (automáticas no `pnpm dev`, tanto com `commerce` quanto em apps base com `APP_DB`; para aplicá-las você mesmo no `APP_DB`, execute `CI=true pnpm exec cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local --dir app-migrations --table app_migrations`; use `--apply-migrations` em produção).
- **Ver logs do Workers**: para acompanhar logs em tempo real, abra **Workers & Pages → selecione o Worker → Logs → Live** sem alterar a configuração. Para armazenar e pesquisar logs históricos, mude `observability` em `cloudflare.config.ts` para `enabled: true` e faça novo deploy.

## Atualizar um projeto existente

Para trazer novas atualizações do **A7s Builder** com segurança para um projeto já gerado (manualmente ou com Claude Code usando Claude Opus 5.6, Codex ou Orca), comece na raiz do site com Node 24, Git e pnpm seguindo o fluxo de três comandos em [UPGRADING.md](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#upgrade-an-existing-site) (mostra o plano primeiro, faz backup e grava apenas arquivos seguros):

```sh
pnpm upgrade:starter --target /path/to/project-copy --apply-safe
```

Para apenas visualizar o plano sem gravar, use `--plan`. Execute em ordem cada comando `Next:` exibido: confira o [preflight de migração do Commerce](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight) sem alterar `0001..0015`, use `--migrate --remote-config` para sites publicados (`--local` apenas em prévia local parada) e confirme com `--verify` até obter `verified: true` antes de publicar. Arquivos `userOwned` nunca são sobrescritos e `src/routeTree.gen.ts` é regenerado via `pnpm run typecheck`.
