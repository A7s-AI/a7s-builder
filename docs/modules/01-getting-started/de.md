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
title: "Schnellstart: Von der Idee zur lokalen Vorschau"
nav_label: "Schnellstart"
summary: "Starte ohne Docker oder API-Schlüssel mit einer lokalen $0-Vorschau, ergänze Module sicher mit --add und prüfe den Deploy offline per cf CLI."
hero_alt: "Lokale Vorschau unter /studio mit Eingabefeld für die Produktbeschreibung und Beispielen."
---

Jedes **A7s Builder**-Projekt beginnt mit einer kostenlosen lokalen Vorschau ohne Docker, bevor Cloud-Ressourcen, API-Schlüssel oder Zahlungskonten eingerichtet werden.

## Ablauf & Kosten im Überblick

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

Für den Produktivbetrieb startet Cloudflare Workers Paid ab 5 $/Monat (inkl. Grundkontingent); KI-Modell-API-Nutzung und Verbrauch darüber hinaus werden separat berechnet.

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

Lade den MIT-lizenzierten Quellcode herunter, prüfe den Plan, generiere das Projekt und starte `pnpm dev` (mit der offiziellen Cloudflare `cf` CLI). Der erste Befehl lädt denselben Inhalt wie das öffentliche Tag, als eine kleine Datei. Wenn du nur GitHub nutzen möchtest, führe nur den Teil nach `||` aus:

```sh
curl -fL --connect-timeout 15 -m 180 --retry 1 --retry-max-time 30 -o a7s-builder.tgz https://builder.a7s.ai/download/a7s-builder-latest.tar.gz && tar -xzf a7s-builder.tgz || git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder

pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

Die Dateianzahl variiert je nach Version. Beispielausgabe von `--plan`:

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

## Auf deinem Cloudflare-Konto live schalten

Wenn lokale Vorschau und Qualitätsgates grün sind, melde dich mit einem Einzelkonto-Profil der offiziellen `cf` CLI (`cf@1.0.0`) an, prüfe Remote-Voraussetzungen zuerst schreibgeschützt und starte das Deploy erst nach Prüfung von Ressourcen und Kosten:

```sh
pnpm exec cf auth login --profile default
pnpm exec cf auth whoami --profile default --json
node scripts/deploy.mjs --profile default --discover-url
pnpm run deploy --profile default --remote-check --url "$ORIGIN" --secrets-file "$SECRET_FILE"
pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE"
```

Speichere Laufzeit-Secrets außerhalb des Projekts in einer `0600`-JSON-Datei, hänge `--create-missing --apply-migrations` nur bei einer freigegebenen Ersteinrichtung von Datenbank oder Live-Media an und prüfe nach dem Go-Live `GET /api/version`. Die vollständigen Runbooks stehen in [template/cloudflare.md](https://github.com/A7s-AI/a7s-builder/blob/main/template/cloudflare.md) und [docs/INSTALLATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/INSTALLATION.md).

## Eigene Domain verbinden

Sobald dein Worker online ist und deine Domain als aktive Zone im selben Cloudflare-Konto (mit Cloudflare-DNS) liegt, verbindest du deine Domain im [Cloudflare Dashboard](https://dash.cloudflare.com/) ohne manuelle DNS-Einträge:

1. Öffne **Workers & Pages**, wähle deinen bereitgestellten Worker und gehe zu **Settings** → **Domains & Routes**.
2. Klicke auf **+ Add**, wähle **Custom Domain**, gib den vollständigen Hostnamen ein (zum Beispiel `app.example.com`) und bestätige mit **Add Custom Domain**. Besteht für diesen Hostnamen bereits ein `CNAME`-Eintrag, lässt sich die Custom Domain nicht hinzufügen; prüfe vor dem Umzug einer bestehenden Website zuerst Umstellungszeitpunkt und Zweck des alten Eintrags, bevor du den kollidierenden `CNAME` entfernst.
3. Cloudflare legt den DNS-Eintrag automatisch an und stellt ein SSL/TLS-Zertifikat aus; die Zertifikatsausstellung benötigt einen Moment, bevor HTTPS-Anfragen aktiv werden (siehe [Cloudflare Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)).
4. Falls Commerce oder Live-Media-Callbacks aktiv sind, aktualisiere `STARTER_COMMERCE_ORIGIN` und `seo.siteUrl` auf die neue `https://`-Domain und prüfe `GET /api/version` erneut.

## Fehlerbehebung bei Deploy-Fehlern und nicht erreichbarer Website

Wenn Installation, Deployment oder das Öffnen der Website fehlschlägt, prüfe diese drei Ebenen der Reihe nach:

- **Installation oder lokaler Build schlägt fehl (`pnpm install`, `cf build`)**: Prüfe, ob `node -v` Node.js 24+ und `pnpm -v` `10.34.5` ausgibt, und starte `pnpm run deploy:check --profile default`, um fehlende Bindings oder Secret-Namen zu sehen.
- **Deploy-Fehler oder Cloudflare-Login-Probleme**: Prüfe das aktive Konto per `pnpm exec cf auth whoami --profile default --json`, wiederhole `--remote-check` und lies die Terminal-Ausgabe sowie **Workers & Pages → Logs** im Cloudflare Dashboard.
- **Website nach dem Deploy nicht erreichbar**: Rufe `GET /api/version` auf, prüfe unter **Domains & Routes** Zertifikatsstatus oder kollidierende `CNAME`-Einträge und gleiche `STARTER_COMMERCE_ORIGIN` sowie erforderliche Laufzeit-Secrets ab.
- **Port belegt (`EADDRINUSE`) und fehlende Tabelle (`no such table`)**: Nutze `pnpm dev -- --port <Port>` bei belegtem Preview-Port (9229-Konflikte wechseln nur den Inspector-Port und behalten die lokale DB). Bei `no such table` prüfe, ob die Migrationen gelaufen sind (bei `pnpm dev` automatisch, mit `commerce` ebenso wie in Basis-Apps mit `APP_DB`; für `APP_DB` von Hand: `CI=true pnpm exec cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local --dir app-migrations --table app_migrations`; im Produktiv-Deploy mit `--apply-migrations`).
- **Workers-Logs prüfen**: Live-Logs siehst du ohne Konfigurationsänderung unter **Workers & Pages → Worker auswählen → Logs → Live**. Zum Speichern und Durchsuchen früherer Logs stelle `observability` in `cloudflare.config.ts` auf `enabled: true` und deploye erneut.

## Bestehendes Projekt aktualisieren

Um neuere **A7s Builder**-Änderungen sicher in ein bestehendes Projekt zu übernehmen (manuell oder mit Claude Code auf Claude Opus 5.6, Codex oder Orca), starte im Projektstamm mit Node 24, Git und pnpm den sicheren Drei-Befehle-Ablauf aus [UPGRADING.md](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#upgrade-an-existing-site) (zeigt zuerst den Plan, erstellt ein Backup und schreibt nur sichere Dateien):

```sh
pnpm upgrade:starter --target /path/to/project-copy --apply-safe
```

Eine optionale schreibgeschützte Vorschau läuft mit `--plan`. Folge danach jedem ausgegebenen `Next:`-Befehl: Führe vor D1-Migrationen den [Commerce-Migrations-Preflight](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight) aus, ohne `0001..0015` zu ändern, nutze `--migrate --remote-config` für Live-Sites (`--local` nur für eine gestoppte lokale Vorschau) und prüfe abschließend mit `--verify` bis `verified: true`. `userOwned`-Dateien werden nie überschrieben und `src/routeTree.gen.ts` entsteht über `pnpm run typecheck`.
