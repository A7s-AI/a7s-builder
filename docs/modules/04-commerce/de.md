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
title: "Commerce, 3 Zahlungsanbieter & Guthaben-Ledger"
nav_label: "Commerce & Zahlung"
summary: "Waffo Pancake → Dodo Payments → Stripe mit 63 Commerce-Tabellen, 37 Triggern, Guthaben-Ledger (Ablauf zuerst), umkehrbarer Dispute-Sperre und 2-Stufen-E2E."
hero_alt: "A7s Builder Ablauf der umkehrbaren Dispute-Sperre für open, won und lost."
---

Das Modul `commerce` verbindet **Waffo Pancake → Dodo Payments → Stripe** mit einem atomaren **Guthaben-Ledger (Ablauf zuerst)** direkt auf Cloudflare D1.

## Zahlungs- & Dispute-Ablauf

```mermaid
flowchart LR
  A["Waffo / Dodo / Stripe"] --> B["Signaturprüfung"]
  B --> C["db.batch() Ledger"]
  C --> D["open/won/lost"]
  D --> E["Guthaben & Belege"]
```

![Anonymisierte Zahlungseinstellungen für Waffo Pancake, Dodo Payments und Stripe](/docs/assets/docs/commerce/admin-settings-payments-sanitized.webp)

| Reihenfolge | Anbieter | Profil | Webhook |
| --- | --- | --- | --- |
| 1 (Standard) | **Waffo Pancake** *(Sponsor)* | Ohne Firma · AIGC-freundlich | RSA-SHA256 (`/api/commerce/webhooks/waffo`) |
| 2 | **Dodo Payments** *(Sponsor)* | Günstige Firmenzahlungen (`3.8% + $0.40`) | Standard Webhooks (`/api/commerce/webhooks/dodo`) |
| 3 | **Stripe** *(integriert)* | Bestehende Konten | HMAC (`/api/commerce/webhooks/stripe`) |

## Schema & Invarianten

Laut `SCHEMA_INVENTORY` umfasst `0001..0014` **63 Commerce-Tabellen, 1 View (`starter_batch_balance`) und 37 Trigger**. Alle 19 SQL-Dateien definieren **68 Tabellen und 37 Trigger** (**69 D1-Tabellennamen** inklusive `starter_owner_environment`).

- Kein `db.transaction()` auf D1: Updates laufen über `db.batch()`, SQLite-Trigger und `chunkByD1Params` (`<= 80` Parameter).
- Doppelte Abos blockiert `409 subscription_already_active`.
- Einlösecodes (`COMMERCE_REDEEM_ENABLED=true`) auf aktiven Abos liefern `409 redeem_paid_subscription_conflict`.

![A7s Builder Abrechnungsübersicht mit Paketen, Abos und bezahlten Belegen](/docs/assets/docs/commerce/account-billing-en.webp)

## Umkehrbare Dispute-Sperre & Anmeldebonus

`dispute.ts` nutzt `upstream_at_ms` und eine irreversible `reclaim_applied`-Sperre (`open` friert ein, `won` gibt frei, `lost` bucht einmalig zurück).

![Konfiguration des verifizierten Anmeldebonus mit UTC-Tageslimit und Domain-Sperrliste](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

`SIGNUP_BONUS_ENABLED` startet auf `false`. Aktiviert vergibt die Verifizierung `20` Credits (`30` Tage, maximal `200`/UTC-Tag); Wegwerf-Domains sperren nur Gratis-Boni.

## Zweistufiges E2E-Testing

![E2E-Bericht mit Trennung zwischen Tier 1 Signaturtests und Tier 2 Live-Sandboxes](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| Stufe | Befehl | Status |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`** (ohne Zugangsdaten, echte Signaturprüfung) |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | Bereit; wartet auf Test-Credentials und HTTPS-Tunnel |
| Cleanup | `pnpm run test:e2e:commerce:cleanup` | Idempotent, lehnt `livemode === true` ab |

> [!CAUTION]
> Tier 2 erst nach einem echten Sandbox-Lauf mit den Zugangsdaten des Händlers als bestanden melden.

## Commerce vor der Migration schreibgeschützt prüfen

Das alte Skript endete beim direkten Aufruf mit Code 0, ohne die Datenbank abzufragen. Prüfe vor dieser Migration erneut mit v1.5.0 oder neuer. Ohne Argumente zeigt die neue Version die Hilfe und endet mit einem Fehlercode. Das bestätigt nur die neue Schnittstelle.

Führe im neuen A7s Builder-Repository `pnpm upgrade:starter --target /path/to/project-copy --plan` für eine isolierte Projektkopie aus. Bereite dort nach Plan `commerce/preflight.mjs`, die Abhängigkeiten in `scripts/` und `media/`, die passenden Migrationsverzeichnisse und den zugehörigen Code vor. Behalte Anpassungen und bisherige SQL-Dateien bei. Dienst und Versionsdaten bleiben unverändert. Führe im Stammverzeichnis der Kopie des generierten Projekts `pnpm install --frozen-lockfile` aus.

Wähle dort einen Befehl. `ORIGIN` ist der Origin der gebundenen Website. Origin und `--mode` müssen exakt mit `starter_environment` übereinstimmen. `test` und `live` sind Beispiele, unabhängig vom Speicherort. Für Commerce allein genügt der jeweilige Befehl. Teilt Media dieselbe Datenbank, ergänze bei beiden Varianten `--media`. Dieser Befehl gilt nicht für die separate Datenbank von Owner Studio. Die Migrationen des Websitebetreibers werden dort in der Tabelle `starter_owner_migrations` protokolliert.

**Lokale Datenbank bestimmen.** Prüfe in der ursprünglichen Konfiguration `STARTER_COMMERCE_DB_ID`, `STARTER_COMMERCE_ORIGIN` und `STARTER_COMMERCE_MODE`. Die Commerce-Vorschau verwendet standardmäßig `http://127.0.0.1:5173` (Port anpassen) und `test`. Der gespeicherte Wert `test` oder `live` ist unabhängig vom Konfigurationsmodus von `cf`. Gib keine Schlüssel oder Zustandsdateien der Vorschau weiter. Lies für die Standardvorschau nur das Feld `database` aus `.cloudflare/commerce-preview-<port>.json`.

Stoppe lokale Schreibzugriffe. Setze im Projektverzeichnis `ORIGIN` auf den erwarteten Origin und `MODE` auf den erwarteten Commerce-Modus. Führe den Befehl in einer POSIX-Shell mit Node 24 aus (`cf` 1.0.0). Er prüft private temporäre Kopien jeder Datenbank samt vorhandener `-wal`-Datei. Ersetze bei `--persist-to` den Pfad `$PWD/.cloudflare/state` durch das dort angegebene Verzeichnis.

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

Nur bei genau einem Treffer wird ein Pfad ausgegeben. Setze `SQLITE_FILE` auf diesen absoluten Pfad. Wähle weder pauschal die erste Datei noch `metadata.sqlite`. Fehlt die Kennzeichnung, gehört sie zu einer anderen Website oder ist die Zuordnung unklar, halte an und prüfe Datenbank-ID und Verzeichnis. Korrigiere bei bestätigter Datenbank nur den falschen Parameter. `--origin` enthält Protokoll und Port, ohne Pfad oder abschließenden Schrägstrich. `--mode` muss dem gespeicherten Wert entsprechen. Ändere keine Kennzeichnung und initialisiere keine Datenbank.

```sh
node commerce/preflight.mjs --local "$SQLITE_FILE" --origin "$ORIGIN" --mode test
```

**Remote** Setze `DB_ID` auf die UUID der D1-Datenbank und `PROFILE` auf das berechtigte Cloudflare-Profil.

Befolge die [Anleitung zur Migration und Wiederherstellung](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce). Für kompatible Websites ab v1.3.0 mit Commerce bis `0012` kannst du ein Online-Upgrade bei geringer Auslastung in Betracht ziehen. Sichere einen Wiederherstellungspunkt und prüfe das Ziel. Führe den passenden Befehl einmal pro Migrationsverlauf mit ausstehenden Dateien aus. Er wendet alle ausstehenden Dateien der Reihe nach an. Pro Datenbank darf jeweils nur ein Migrationsbefehl laufen. Prüfe das Ergebnis vor der Bereitstellung. Anfragen können warten oder fehlschlagen. Bei voller Warteschlange kann D1 `overloaded` melden. Bei älterem Stand eine ruhige Zeit wählen und nach der Prüfung zügig wechseln. In v1.1.4 kann die Anmeldung per E-Mail-Link beim alten Dienst nach der Migration kurzzeitig fehlschlagen.

```sh
node commerce/preflight.mjs --remote "$DB_ID" --profile "$PROFILE" --origin "$ORIGIN" --mode live
```

- Verlange Exitcode 0 und prüfe Datenbank, Origin und Modus im Bericht. Vergleiche angewandte und ausstehende Dateien (pending) mit `d1_migrations` und ggf. `starter_media_migrations`. Auch nach erfolgreicher Prüfung kann SQL ausstehen.
- Bei fehlender Ausgabe, Fehlern oder Abweichungen anhalten. Pfad, UUID, Profil und Leserechte prüfen, keine Datenbank initialisieren. Schema- oder Verlaufsfehler an einer Kopie untersuchen, Nummernkonflikte, doppelte Inhaber oder überlappende Abrechnungen manuell klären und erneut prüfen.
- Wird eine gemeinsame Media-Datenbank ohne `--media` erkannt, muss der Befehl mit einem Fehlercode enden. Prüfe den vorgeschlagenen Befehl und wiederhole ihn mit `--media`. Fehlt eine Tabelle oder ein Trigger, vergleiche `sqlite_schema` mit dem Verlauf einer Kopie. Kläre Nummernkonflikte ohne Änderungen am veröffentlichten SQL oder am Verlauf.
- Nach einem erzwungenen Abbruch kann die Migration noch wirksam werden. Beginne nach etwa 10 Sekunden mit der Prüfung. Exitcode, ein einzelner alter Stand oder die Wartezeit reichen nicht für einen Neustart. Bestätige das Ende des Vorgangs und schließe parallele Migrationen aus. Gleiche Buchungen, Verlauf und `sqlite_schema` mehrfach ab. Bei Änderungen oder Zweifeln weiter warten und nachforschen. Erst bei stabilen, konsistenten Ergebnissen ohne Teiländerungen und erfolgreicher erneuter Prüfung nur freigegebene offene Dateien (pending) anwenden. SQL nie manuell erneut einfügen.
