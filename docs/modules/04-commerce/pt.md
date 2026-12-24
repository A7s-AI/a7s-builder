---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, upgrade:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010015-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "Comércio, 3 gateways e razão de créditos"
nav_label: "Comércio e pagamentos"
summary: "Waffo Pancake → Dodo Payments → Stripe com 67 tabelas, 39 triggers, razão de créditos (expiração primeiro), congelamento reversível por disputa e E2E em dois níveis."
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

- **Primeiro, o que você vende**: Waffo Pancake e Dodo Payments só aceitam entrega digital. Para produtos enviados ou serviços feitos por uma pessoa (presenciais ou ao vivo on-line), não solicite conta neles: use a Stripe se tiver empresa em um país atendido; caso contrário, o site só recebe pedidos ou reservas, o sinal é pago fora do site e você o marca como pago ([regras da Waffo](https://docs.waffo.ai/mor/prohibited-products.md), [regras da Dodo](https://docs.dodopayments.com/miscellaneous/merchant-acceptance.md)).
- **Alipay e WeChat Pay**: **Waffo Pancake** aceita Alipay, WeChat Pay e cartões principais sem exigir empresa e atende projetos AIGC. Alipay e WeChat Pay aceitam apenas pagamentos avulsos em CNY ou USD (sem assinaturas); o WeChat Pay limita cada transação por moeda a 3.000 CNY ou 420 USD (apenas WeChat Pay, não Alipay). **Dodo Payments** oferece mais de 40 métodos locais (incluindo WeChat Pay) para empresas.
- **Tabela de segredos obrigatórios**: veja a lista completa de chaves de pagamento, webhook e autenticação em [docs/CONFIGURATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/CONFIGURATION.md#3-runtime-secrets---secrets-file-text-bindings-resource-bindings--custom-extensions).

## Esquema e invariantes

Pelo `SCHEMA_INVENTORY`, `0001..0015` soma **67 tabelas, 1 view (`starter_batch_balance`) e 39 triggers**. Os 20 arquivos SQL totalizam **72 tabelas e 39 triggers** (**73 nomes de tabela D1** com `starter_owner_environment`).

- **Nunca use `db.transaction()` no D1**: as gravações rodam em chamadas atômicas `db.batch()` protegidas por triggers `BEFORE INSERT/UPDATE/DELETE` e por `chunkByD1Params` (`<= 80` parâmetros vinculados por consulta).
- **Proteção contra assinaturas duplicadas**: checkouts paralelos ou repetidos em um grupo pago ativo retornam HTTP `409 subscription_already_active`.
- **Proteção para códigos de resgate**: habilite com `COMMERCE_REDEEM_ENABLED=true`; resgatar sobre uma assinatura paga ativa retorna `409 redeem_paid_subscription_conflict`, e revogar realinha com segurança as janelas sobrepostas.
- **Migrações `0001..0015` imutáveis**: adicione novas migrações após `0015` em vez de editar arquivos SQL já publicados.

![Histórico de cobrança do A7s Builder com pacotes, assinaturas e recibos pagos](/docs/assets/docs/commerce/account-billing-en.webp)

## Congelamento reversível por disputa e bônus de cadastro

`dispute.ts` combina `upstream_at_ms` com a trava `reclaim_applied` (`open` congela, `won` descongela, `lost` recolhe uma única vez).

Os créditos continuam disponíveis durante um reembolso pendente ou parcial, salvo se houver outra restrição. Se uma contestação formal chegar antes da notificação de pagamento, os benefícios ficam bloqueados assim que o pagamento é identificado até a resolução da contestação.

![Configuração do bônus único após verificação com teto diário UTC e lista de domínios](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]

## Como reembolsar um pedido de cliente

1. Entre como administrador, abra `/admin/orders` e localize o pedido pago pelo ID, e-mail do cliente ou gateway.
2. Abra os detalhes para conferir o valor e o lote de créditos vinculado, informe o motivo e clique em «Confirmar reembolso total» (somente reembolso total).
3. O servidor envia o reembolso ao gateway original (Waffo Pancake, Dodo Payments ou Stripe) e estorna atomicamente os créditos não usados assim que o webhook retorna.

## E2E em dois níveis

![Relatório E2E separando contratos assinados Tier 1 e sandboxes reais Tier 2](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| Nível | Comando | Status atual |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`** (sem credenciais, assinaturas reais) |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | Pronto; aguarda credenciais sandbox e túnel HTTPS |
| Limpeza | `pnpm run test:e2e:commerce:cleanup` | Idempotente; recusa recursos `livemode === true` |

> [!CAUTION]
> Só confirme a aprovação no Tier 2 após um teste real com as credenciais de sandbox do lojista.


## Como vender cursos em vídeo

Instale `--modules commerce` (não instale o módulo de contêineres `video`, destinado à geração de vídeo por IA). Armazene os vídeos originais em um bucket R2 privado (`PAID_FILES`, nunca em `public/`) e transmita via endpoint `Range` com verificação de acesso para impedir links diretos. Veja a receita completa em [START.md Seção 9](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#sell-access-inside-your-own-page-paid-videos-courses-downloads-pay-per-use).

## Atualizar o Commerce com três comandos

1. Abra o terminal na raiz do código do site com Node 24, Git e pnpm.
2. Em `/admin/updates`, execute **Review and apply safe files** (`--apply-safe`) ou o [comando direto](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#first-command-for-older-sites). O plano está incluído. Com `--plan` à parte, são 4 comandos.
3. Copie o comando após `Next:` com `--migrate --remote-config` para o site publicado ou `--local` para uma prévia local parada.
4. Confira o banco, a origem, o modo e as migrações pendentes. Siga as [orientações de manutenção](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce). Para `0015`, pause as gravações afetadas, mantenha os webhooks de pagamento ativos (retorne `503` na manutenção) e confirme com `yes`.
5. Copie o comando com `--verify` após `Next:` para o mesmo destino. Exija `verified: true` e nenhuma pendência. Faça a implantação separadamente.

### Verificação somente leitura antes de migrar o Commerce

Antes da v1.5.0, o script independente não consultava o banco. Obtenha a [CLI atual](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight). Para várias prévias paradas, adicione `--local-port` e a porta. Se o Media usar o mesmo banco, adicione `--media`.

```sh
node commerce/preflight.mjs --local-preview
```
