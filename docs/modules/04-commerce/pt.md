---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.5.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, upgrade:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010014-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "Comércio, 3 gateways e razão de créditos"
nav_label: "Comércio e pagamentos"
summary: "Waffo Pancake → Dodo Payments → Stripe com 63 tabelas, 37 triggers, razão de créditos (expiração primeiro), congelamento reversível por disputa e E2E em dois níveis."
hero_alt: "Fluxo de congelamento reversível por disputa no A7s Builder para open, won e lost."
---

O módulo `commerce` integra **Waffo Pancake → Dodo Payments → Stripe** com um **razão de créditos (expiração primeiro)** atômico no Cloudflare D1.

## Fluxo de pagamentos e disputas

```mermaid
flowchart LR
  A["Waffo / Dodo / Stripe"] --> B["Assinatura"]
  B --> C["db.batch()"]
  C --> D["open/won/lost"]
  D --> E["Créditos e recibos"]
```

![Configuração de pagamentos anonimizada para Waffo Pancake, Dodo Payments e Stripe](/docs/assets/docs/commerce/admin-settings-payments-sanitized.webp)

| Ordem | Gateway | Perfil ideal | Webhook |
| --- | --- | --- | --- |
| 1 (padrão) | **Waffo Pancake** *(patrocinador)* | Sem empresa · Pró-AIGC | RSA-SHA256 (`/api/commerce/webhooks/waffo`) |
| 2 | **Dodo Payments** *(patrocinador)* | Pagamentos empresa · menor taxa (`3.8% + $0.40`) | Standard Webhooks (`/api/commerce/webhooks/dodo`) |
| 3 | **Stripe** *(nativo)* | Contas já ativas | HMAC (`/api/commerce/webhooks/stripe`) |

## Esquema e invariantes

Pelo `SCHEMA_INVENTORY`, `0001..0014` soma **63 tabelas, 1 view (`starter_batch_balance`) e 37 triggers**. Os 19 arquivos SQL totalizam **68 tabelas e 37 triggers** (**69 nomes de tabela D1** com `starter_owner_environment`).

- Nunca use `db.transaction()` no D1: opere com `db.batch()`, triggers e `chunkByD1Params` (`<= 80` parâmetros).
- Assinaturas duplicadas retornam `409 subscription_already_active`.
- Códigos de resgate (`COMMERCE_REDEEM_ENABLED=true`) retornam `409 redeem_paid_subscription_conflict` em assinaturas pagas ativas.

![Histórico de cobrança do A7s Builder com pacotes, assinaturas e recibos pagos](/docs/assets/docs/commerce/account-billing-en.webp)

## Congelamento reversível por disputa e bônus de cadastro

`dispute.ts` combina `upstream_at_ms` com a trava `reclaim_applied` (`open` congela, `won` descongela, `lost` recolhe uma única vez).

![Configuração do bônus único após verificação com teto diário UTC e lista de domínios](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

`SIGNUP_BONUS_ENABLED` começa em `false`. Ativado, concede `20` créditos (`30` dias, limite diário UTC de `200`); domínios descartáveis bloqueiam apenas o bônus gratuito.

## E2E em dois níveis

![Relatório E2E separando contratos assinados Tier 1 e sandboxes reais Tier 2](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| Nível | Comando | Status atual |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`** (sem credenciais, assinaturas reais) |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | Pronto; aguarda credenciais sandbox e túnel HTTPS |
| Limpeza | `pnpm run test:e2e:commerce:cleanup` | Idempotente; recusa recursos `livemode === true` |

> [!CAUTION]
> Só confirme a aprovação no Tier 2 após um teste real com as credenciais de sandbox do lojista.

## Verificação somente leitura antes de migrar o Commerce

O script antigo, executado sozinho, retornava o código 0 sem consultar o banco. Antes desta migração, repita a verificação com a versão v1.5.0 ou posterior. Sem argumentos, a exibição da ajuda e o código de saída diferente de zero apenas identificam a nova interface.

No novo repositório do A7s Builder, execute `pnpm upgrade:starter --target /path/to/project-copy --plan` em uma cópia isolada. Siga o plano para preparar `commerce/preflight.mjs`, as dependências em `scripts/` e `media/`, os diretórios de migração aplicáveis e o código correspondente. Preserve as personalizações e o SQL histórico. Mantenha o serviço e a versão atuais. Na raiz da cópia do projeto gerado, execute `pnpm install --frozen-lockfile`.

Escolha um comando nesse diretório. `ORIGIN` é a origem do site vinculado. A origem e `--mode` devem corresponder exatamente a `starter_environment`. Os exemplos `test` e `live` independem da localização. Para Commerce sozinho, use o comando como está. Se o Media compartilhar o banco, acrescente `--media` a qualquer uma das opções. O registro separado do Owner fica de fora.

**Identifique o banco local.** Confira em particular `STARTER_COMMERCE_DB_ID`, `STARTER_COMMERCE_ORIGIN` e `STARTER_COMMERCE_MODE` na configuração original do site. A prévia do Commerce usa por padrão `http://127.0.0.1:5173` (ajuste a porta) e `test`. O marcador do site registra `test` ou `live` independentemente do modo de configuração do `cf`. Não compartilhe chaves nem arquivos de estado da prévia. Na prévia padrão, consulte apenas o campo `database` de `.cloudflare/commerce-preview-<port>.json`.

Suspenda as gravações locais. Na raiz do projeto, defina `ORIGIN` e `MODE` com a origem do site e o modo do Commerce esperados. Execute este comando em um shell POSIX com Node 24 (`cf` 1.0.0). Ele verifica cópias temporárias privadas de cada banco e do arquivo `-wal` correspondente, se houver. Se usou `--persist-to`, substitua `$PWD/.cloudflare/state` pelo diretório indicado.

```sh
node --input-type=module -e '
import { copyFileSync, lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
const [origin, mode, state] = process.argv.slice(1)
const dir = resolve(state, "v3/d1/miniflare-D1DatabaseObject")
const scratch = mkdtempSync(join(tmpdir(), "d1-"))
try {
  if (!origin || !["test", "live"].includes(mode)) throw Error()
  const matches = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".sqlite") || name === "metadata.sqlite") continue
    const file = join(dir, name), copy = join(scratch, name)
    if (lstatSync(file + "-journal", { throwIfNoEntry: false })) throw Error()
    for (const suffix of ["", "-wal"]) {
      const info = lstatSync(file + suffix, { throwIfNoEntry: false })
      if (!info && suffix) continue
      if (!info?.isFile()) throw Error()
      copyFileSync(file + suffix, copy + suffix)
    }
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type=? AND name=?").get("table", "starter_environment")) continue
      const rows = db.prepare("SELECT origin, mode FROM starter_environment WHERE slot=1").all()
      if (rows.length > 1) throw Error()
      if (rows[0]?.origin === origin && rows[0].mode === mode) matches.push(file)
    } finally { db.close() }
  }
  if (matches.length !== 1) throw Error()
  console.log(matches[0])
} catch {
  console.error("Stop. Check the state directory, database ID, expected origin and mode.")
  process.exitCode = 1
} finally { rmSync(scratch, { recursive: true }) }
' "$ORIGIN" "$MODE" "$PWD/.cloudflare/state"
```

O caminho só aparece quando há uma única correspondência. Defina `SQLITE_FILE` com esse caminho absoluto. Não escolha o primeiro por padrão nem use `metadata.sqlite`. Se o marcador faltar, indicar outro site ou houver ambiguidade, pare e confira o ID do banco e o diretório. Com o destino confirmado, corrija apenas o argumento incorreto. `--origin` inclui protocolo e porta, sem caminho nem barra final. `--mode` deve corresponder ao valor registrado. Não altere o marcador nem inicialize o banco.

```sh
node commerce/preflight.mjs --local "$SQLITE_FILE" --origin "$ORIGIN" --mode test
```

**Remoto** Defina `DB_ID` com o UUID do D1 de destino e `PROFILE` com o perfil autorizado da Cloudflare.

Siga o [procedimento de migração e recuperação](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce). Para sites compatíveis a partir da v1.3.0 com Commerce migrado até `0012`, você pode considerar a atualização online em horário de baixo movimento. Registre um ponto de recuperação e confira o destino. Para cada histórico com arquivos pendentes, execute uma vez o comando correspondente. O comando aplica todos os arquivos pendentes em ordem. Execute apenas um comando de migração por vez em cada banco. Verifique novamente antes de publicar. As solicitações podem aguardar ou falhar. Com a fila cheia, o D1 pode retornar `overloaded`. Para históricos anteriores, escolha um horário tranquilo e troque a versão logo após a verificação. Na v1.1.4, o login por link de e-mail no serviço antigo pode falhar brevemente após a migração.

```sh
node commerce/preflight.mjs --remote "$DB_ID" --profile "$PROFILE" --origin "$ORIGIN" --mode live
```

- Exija código de saída 0 e confira o banco, a origem e o modo no relatório. Compare os arquivos aplicados e pendentes (pending) com `d1_migrations` e, quando aplicável, `starter_media_migrations`. A verificação pode passar com SQL pendente.
- Pare se faltar o relatório ou houver erro ou divergência. Confira caminho, UUID, perfil e permissão de leitura sem inicializar o banco. Investigue anomalias de esquema ou histórico em uma cópia. Resolva manualmente conflitos de numeração, proprietários duplicados ou cobranças sobrepostas e verifique novamente.
- Se o Media for detectado no mesmo banco sem `--media`, o código de saída deve ser diferente de zero. Confira o comando sugerido e repita com `--media`. Se faltar uma tabela ou um gatilho, compare `sqlite_schema` e o histórico em uma cópia. Resolva conflitos de numeração sem alterar o SQL publicado nem o histórico.
- A migração pode terminar após uma interrupção forçada. Aguarde cerca de 10 segundos antes de verificar. O código de saída, uma leitura antiga ou o tempo decorrido não bastam para repetir. Confirme que a operação terminou e que não há outra migração em curso. Compare várias vezes o livro-razão, os históricos e `sqlite_schema`. Se houver mudança ou dúvida, aguarde e investigue. Somente com resultados estáveis e coerentes, sem alterações parciais e após nova verificação bem-sucedida, retome as pendências (pending) autorizadas. Nunca cole SQL para executá-lo de novo.
