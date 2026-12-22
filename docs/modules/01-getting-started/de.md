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
title: "Schnellstart: Von der Idee zur lokalen Vorschau"
nav_label: "Schnellstart"
summary: "Starte ohne Docker oder API-Schlüssel mit einer lokalen $0-Vorschau, ergänze Module sicher mit --add und prüfe den Deploy offline per cf CLI."
hero_alt: "Lokale Vorschau unter /studio mit Eingabefeld für die Produktbeschreibung und Beispielen."
---

Jedes **A7s Builder**-Projekt beginnt mit einer kostenlosen lokalen Vorschau ohne Docker, bevor Cloud-Ressourcen, API-Schlüssel oder Zahlungskonten eingerichtet werden.

## Ablauf im Überblick

```mermaid
flowchart LR
  A["Idee + start.md"] --> B["--plan Trockenlauf"]
  B --> C["Lokale $0-Vorschau"]
  C --> D["--add Module"]
  D --> E["deploy:check (cf CLI)"]
  E --> F["Deploy nach Freigabe"]
```

| Phase | Befehl | Kosten | Wirkung |
| --- | --- | --- | --- |
| Planen | `pnpm create:starter --target ../my-product --preset launch-assistant --plan` | $0 | Zeigt Dateiliste und Konflikte als JSON, ohne zu schreiben |
| Vorschau | `pnpm dev` | $0 | Startet Vite + lokalen Worker mit `DEMO_MODE='true'` |
| Erweitern | `pnpm create:starter --target ../my-product --add marketing,commerce --plan` | $0 | Ergänzt Module und behält deine `src/routes/index.tsx` |
| Prüfen | `pnpm run deploy:check --profile default` | $0 | Prüft `cf build`, Bindings und Secret-Namen offline |

> [!TIP]
> Führe vor jedem Schreibvorgang zuerst `--plan` aus und stelle sicher, dass kein Feld `conflicts` zurückgegeben wird.

## Voraussetzungen

Installiere **Node.js 24 LTS+** (kompatibel mit Node 26 LTS) und **pnpm 10.34.5**.

Fehlt Corepack wie bei Node.js 26, verwenden Sie `npm install -g pnpm@10.34.5` anstelle des folgenden Corepack-Befehls.

```sh
node -v
corepack enable && corepack prepare pnpm@10.34.5 --activate
pnpm -v
```

Für die lokale Vorschau brauchst du **weder** Docker noch KI-Schlüssel oder Händlerkonten.

## Lokale $0-Vorschau starten

Klone das MIT-Repository, prüfe den Plan, generiere das Projekt und starte `pnpm dev` (mit der offiziellen Cloudflare `cf` CLI):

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

Die Dateianzahl variiert je nach Version. Beispielausgabe von `--plan`:

```json
{
  "project": "my-product-aaed0f92e8c9",
  "source": "5a730e5a1f97175a0a49532f26df26dd74dfa660",
  "modules": ["launch-assistant", "image", "video", "tts", "agent-api", "media", "a7s"],
  "wouldWrite": 361,
  "kept": 0
}
```

> [!NOTE]
> `DEMO_MODE` wird beim Build automatisch aus den installierten Modulen und `site.config.json` abgeleitet. Lege kein Feld `demoMode` in `site.config.json` an. Live-Generierung (`MEDIA_LIVE='true'`) startet erst mit `media`, aktivem Commerce oder Owner-Modus und `media.enabled: true`.

Öffne die ausgegebene URL und wähle **Use an example → Preview sample**, um das 15-Sekunden-Beispielvideo, Poster, Sprache, Untertitel und das ZIP-Paket zu testen. Mit `--name my-product` legst du einen festen Worker-Namen ohne zufälliges Suffix fest.

## Module ergänzen, ohne die Startseite zu verlieren

**A7s Builder** trennt zehn physische Module von Feature-Schaltern innerhalb von `commerce`:

| Modul | Inhalt |
| --- | --- |
| `launch-assistant` | Vollständiges Demo-Studio mit 7 lokalen Beispieldateien |
| `image`, `video`, `tts` | Einzelne Studio-Modi und passende Beispieldateien |
| `agent-api` | `/agent.md`, REST `/api/v1/media/*` und Streamable HTTP `POST /mcp` |
| `media` | Live-KI-Pipeline, `/media`, D1-Job-Ledger und privates R2 |
| `sandbox` | `SandboxExecutor` (lokaler `$0`-Trockenlauf, live mit `@cloudflare/sandbox`) |
| `marketing` | 8-sprachiges `/landing`, `/pricing`, `/blog`, `/changelog` und `/waitlist` |
| `a7s` | Vorschau für **A7s Analytics** (`/analytics-preview`) und `/admin`-Guide |
| `commerce` | Konten, Guthaben-Ledger, **Waffo Pancake → Dodo Payments → Stripe**, `/account` |

Führe Erweiterungen aus dem `a7s-builder`-Verzeichnis aus:

```sh
pnpm create:starter --target ../my-product --add marketing,commerce --plan
pnpm create:starter --target ../my-product --add marketing,commerce
cd ../my-product
pnpm install --frozen-lockfile
```

> [!WARNING]
> Bei bestehenden Projekten, die **nicht** mit A7s Builder erstellt wurden, darfst du nur `--plan` ausführen. Überschreibe niemals fremde Frameworks.

`scripts/create.mjs` schützt deine angepasste `src/routes/index.tsx` und prüft über `scripts/base-upgrade.mjs` die Commerce-Migrationskette.

## Lokale Qualitätsgates und Offline-Prüfung

Vor einem Cloudflare-Deploy laufen diese fünf Befehle im Zielprojekt:

```sh
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:core
pnpm run deploy:check --profile default
```

`deploy:check` nutzt `cf@1.0.0` (`cloudflare.config.ts`) und prüft Bindings sowie Secret-Namen offline. Nach dem freigegebenen Deploy bestätigt `GET /api/version` den laufenden Stand.

## Empfohlene Anbieter (ohne Bindung)

- **Textmodelle**: BF16.ai (Sponsor, unzensierte LLM-API) oder das integrierte OpenRouter.
- **Multimodal**: EvoLink (Sponsor, günstigere Multimodal-API) oder eigener Adapter in `ProviderRegistry`.
- **Zahlungen** (empfohlene Reihenfolge): **Waffo Pancake** (Sponsor, ohne Firma und AIGC-freundlich) → **Dodo Payments** (Sponsor, günstige Firmenzahlungen) → **Stripe**.
- **Analyse**: Sobald du Funnels, KI-Crawler und Umsatz beobachten willst, kannst du das Nutzerverhalten mit **A7s Analytics** analysieren.
