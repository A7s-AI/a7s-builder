import type { LegalDocumentCopy, LegalDocumentKind, ResolvedLegalFields } from './types.ts'

export const UNFILLED_PREVIEW_DE = 'Vom Shopbetreiber noch nicht ausgefüllt'

export function buildGermanDoc(kind: LegalDocumentKind, f: ResolvedLegalFields): LegalDocumentCopy {
  const effectiveLabel = f.effectiveDate ? `Gültig ab: ${f.effectiveDate}` : 'Aktuelle Fassung'
  const contactAction = f.email
    ? `eine E-Mail an ${f.email}`
    : f.isLocalPreview
      ? `unseren Support (${UNFILLED_PREVIEW_DE})`
      : 'die auf dieser Website angegebenen Kontaktmöglichkeiten'
  const contactSentence = f.email
    ? `Wenden Sie sich an ${f.email}`
    : f.isLocalPreview
      ? `Support-E-Mail: ${UNFILLED_PREVIEW_DE}`
      : 'Nutzen Sie die auf dieser Website angegebenen Kontaktmöglichkeiten'
  const contactVerb = f.email
    ? `schreiben Sie an ${f.email}`
    : f.isLocalPreview
      ? `kontaktieren Sie den Support (${UNFILLED_PREVIEW_DE})`
      : 'nutzen Sie die auf dieser Website angegebenen Kontaktmöglichkeiten'

  if (kind === 'privacy') {
    const collectParagraph = f.hasCommerce
      ? `${f.entity} („wir“, „uns“) erhebt nur das für den Betrieb von ${f.product} erforderliche Mindestmaß an Daten, etwa Kontokontaktdaten, über unsere Zahlungspartner verarbeitete Bestellkennungen sowie von Ihnen eingegebene Inhalte zur Bereitstellung der angeforderten Ergebnisse.`
      : `${f.entity} („wir“, „uns“) erhebt nur das für den Betrieb von ${f.product} erforderliche Mindestmaß an Daten, etwa von Ihnen eingegebene Inhalte zur Bereitstellung der angeforderten Ergebnisse sowie notwendige technische Betriebsprotokolle.`
    const useParagraph = f.hasCommerce
      ? `Wir verarbeiten Daten ausschließlich, um ${f.product} bereitzustellen und abzusichern, Missbrauch und unbefugten Zugriff zu verhindern, Supportanfragen zu beantworten sowie gesetzliche und buchhalterische Pflichten zu erfüllen.`
      : `Wir verarbeiten Daten ausschließlich, um ${f.product} bereitzustellen und abzusichern, Missbrauch und unbefugten Zugriff zu verhindern, Supportanfragen zu beantworten sowie geltende gesetzliche Pflichten zu erfüllen.`
    const retentionParagraph = f.hasCommerce
      ? 'Kontodaten und erzeugte Ergebnisse werden nur so lange aufbewahrt, wie es für die Leistungserbringung oder aufgrund gesetzlicher Vorgaben erforderlich ist. Wir arbeiten mit geprüften Anbietern für Cloud-Infrastruktur, E-Mail-Versand und Zahlungsabwicklung zusammen.'
      : 'Eingegebene Inhalte und Betriebsprotokolle werden nur so lange aufbewahrt, wie es für die Leistungserbringung oder aufgrund gesetzlicher Vorgaben erforderlich ist. Wir nutzen geprüfte Cloud-Infrastrukturanbieter für einen sicheren und zuverlässigen Betrieb.'

    return {
      title: 'Datenschutzerklärung',
      subtitle: `Wie ${f.product} personenbezogene Daten erhebt, verwendet und schützt.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Welche Daten wir erheben',
          paragraphs: [
            collectParagraph,
            'Optionale Nutzungsanalysen bleiben deaktiviert, sofern sie nicht ausdrücklich eingeschaltet werden. Wir verkaufen keine personenbezogenen Daten.',
          ],
        },
        { heading: '2. Wie wir Daten verwenden', paragraphs: [useParagraph] },
        { heading: '3. Speicherdauer und Dienstleister', paragraphs: [retentionParagraph] },
        {
          heading: '4. Ihre Rechte und Kontakt',
          paragraphs: [
            `Je nach geltendem Recht können Sie Auskunft, Berichtigung, Export oder Löschung Ihrer personenbezogenen Daten über ${contactAction} anfordern.`,
          ],
        },
      ],
    }
  }

  if (kind === 'terms') {
    const useSection = f.hasCommerce
      ? {
          heading: '2. Konten und zulässige Nutzung',
          paragraphs: [
            'Sie sind dafür verantwortlich, Ihre Zugangsdaten sicher aufzubewahren und sicherzustellen, dass von Ihnen übermittelte Inhalte geltendem Recht sowie Rechten Dritter entsprechen. Automatisierter Missbrauch, übermäßiges Auslesen oder Versuche, Sicherheitsmechanismen zu umgehen, sind untersagt.',
          ],
        }
      : {
          heading: '2. Zulässige Nutzung',
          paragraphs: [
            'Sie sind dafür verantwortlich, dass von Ihnen übermittelte Inhalte geltendem Recht sowie Rechten Dritter entsprechen. Automatisierter Missbrauch, übermäßiges Auslesen oder Versuche, Sicherheitsmechanismen zu umgehen, sind untersagt.',
          ],
        }
    const orderWording =
      f.productType === 'physical'
        ? 'Physische Waren und zugehörige Bestellungen werden zu den im Checkout angezeigten Preisen abgerechnet. Je nach Lieferadresse können Steuern und Versandkosten anfallen. Einzelheiten zu Rückgaben und Erstattungen finden Sie in unserer Rückerstattungsrichtlinie.'
        : f.productType === 'digital'
          ? 'Digitale Inhalte, Kurse und Einmalkäufe werden zu den im Checkout angezeigten Preisen abgerechnet. Je nach Rechnungsadresse können Steuern anfallen. Einzelheiten zu Erstattungen finden Sie in unserer Rückerstattungsrichtlinie.'
          : 'Kostenpflichtige Leistungen, Buchungen oder Einmalkäufe werden zu den im Checkout angezeigten Preisen abgerechnet. Je nach Rechnungsadresse können Steuern anfallen. Einzelheiten zu Stornierungen und Erstattungen finden Sie in unserer Rückerstattungsrichtlinie.'
    const thirdSection = f.hasCommerce
      ? { heading: '3. Bestellungen und Zahlungen', paragraphs: [orderWording] }
      : {
          heading: '3. Verfügbarkeit und Aktualisierungen',
          paragraphs: [
            `Wir bemühen uns, ${f.product} zuverlässig und verfügbar zu halten, und können Funktionen im Laufe der Zeit aktualisieren oder verbessern. Bei wesentlichen Änderungen aktualisieren wir die Bedingungen auf dieser Seite.`,
          ],
        }
    const lawClause = f.jurisdiction ? `nach dem Recht von ${f.jurisdiction}` : 'nach geltendem Recht'

    return {
      title: 'Nutzungsbedingungen',
      subtitle: `Bedingungen für den Zugriff auf und die Nutzung von ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Annahme der Bedingungen',
          paragraphs: [
            `Durch den Zugriff auf oder die Nutzung von ${f.product}, betrieben von ${f.entity}, stimmen Sie diesen Nutzungsbedingungen sowie unserer Datenschutzerklärung zu.`,
          ],
        },
        useSection,
        thirdSection,
        {
          heading: '4. Haftungsausschluss und anwendbares Recht',
          paragraphs: [
            `${f.product} wird im größten ${lawClause} zulässigen Umfang „wie besehen“ und „nach Verfügbarkeit“ bereitgestellt. ${contactSentence} bei Fragen zu diesen Bedingungen.`,
          ],
        },
      ],
    }
  }

  // Refund policy (de)
  const processing = f.refundProcessingWindow
    ? `Genehmigte Rückerstattungen werden innerhalb von ${f.refundProcessingWindow} auf das ursprüngliche Zahlungsmittel zurückgebucht.`
    : f.isLocalPreview
      ? `Bearbeitungszeit für Rückerstattungen: ${UNFILLED_PREVIEW_DE}.`
      : 'Genehmigte Rückerstattungen werden gemäß den üblichen Bearbeitungszeiten des Zahlungsanbieters auf das ursprüngliche Zahlungsmittel zurückgebucht.'

  const howToRequest = (refPhrase: string) =>
    f.email
      ? `Senden Sie eine E-Mail an ${f.email} mit Ihrer ${refPhrase} und dem Kaufdatum. ${processing}`
      : f.isLocalPreview
        ? `Support-E-Mail: ${UNFILLED_PREVIEW_DE}. ${processing}`
        : `Übermitteln Sie Ihre ${refPhrase} und das Kaufdatum über die auf dieser Website angegebenen Kontaktmöglichkeiten. ${processing}`

  if (f.productType === 'credits') {
    const windowCredits = f.refundWindow
      ? `Anträge, die innerhalb von ${f.refundWindow} ab dem ursprünglichen Kaufdatum eingehen, können geprüft werden, sofern das erworbene Abonnement, Guthabenpaket oder Einmalprodukt noch nicht wesentlich genutzt wurde.`
      : f.isLocalPreview
        ? `Erstattungsfrist: ${UNFILLED_PREVIEW_DE}.`
        : 'Anträge, die zeitnah nach dem ursprünglichen Kaufdatum eingehen, können geprüft werden, sofern das erworbene Abonnement, Guthabenpaket oder Einmalprodukt noch nicht wesentlich genutzt wurde.'
    return {
      title: 'Rückerstattungsrichtlinie',
      subtitle: `Klare Regeln für Abonnements, Guthabenpakete und Einmalkäufe auf ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Antragsfrist', paragraphs: [windowCredits] },
        {
          heading: '2. Fehlgeschlagene Aufgaben und Abrechnungsfehler',
          paragraphs: [
            `Wenn ein bestätigter technischer Fehler die Bereitstellung eines kostenpflichtigen Ergebnisses verhindert und reserviertes Guthaben nicht automatisch freigegeben wird, ${contactVerb} mit Ihrer Bestell- oder Auftragsnummer für eine rasche Gutschrift oder Rückerstattung.`,
          ],
        },
        {
          heading: '3. Kündigung von Abonnements',
          paragraphs: [
            'Sie können wiederkehrende Abonnements jederzeit in Ihren Kontoeinstellungen kündigen. Der Zugang bleibt bis zum Ende des bereits bezahlten Abrechnungszeitraums bestehen, sofern das lokale Recht keine anteilige Erstattung vorschreibt.',
          ],
        },
        {
          heading: '4. Rückerstattung beantragen',
          paragraphs: [
            f.email
              ? `Senden Sie von Ihrer Konto-E-Mail-Adresse eine Nachricht an ${f.email} mit Ihrer Bestellnummer und dem Kaufdatum. ${processing}`
              : f.isLocalPreview
                ? `Support-E-Mail: ${UNFILLED_PREVIEW_DE}. ${processing}`
                : `Übermitteln Sie Ihre Bestellnummer und das Kaufdatum über die auf dieser Website angegebenen Kontaktmöglichkeiten. ${processing}`,
          ],
        },
      ],
    }
  }

  if (f.productType === 'digital') {
    const windowDigital = f.refundWindow
      ? `Anträge, die innerhalb von ${f.refundWindow} ab dem Kaufdatum eingehen, können geprüft werden, sofern die gekauften digitalen Inhalte, Kurse oder Dateien noch nicht heruntergeladen, freigeschaltet oder wesentlich genutzt wurden.`
      : f.isLocalPreview
        ? `Erstattungsfrist: ${UNFILLED_PREVIEW_DE}.`
        : 'Anträge, die zeitnah nach dem Kaufdatum eingehen, können geprüft werden, sofern die gekauften digitalen Inhalte, Kurse oder Dateien noch nicht heruntergeladen, freigeschaltet oder wesentlich genutzt wurden.'
    return {
      title: 'Rückerstattungsrichtlinie',
      subtitle: `Klare Erstattungsregeln für digitale Inhalte und Einmalkäufe auf ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Antragsfrist', paragraphs: [windowDigital] },
        {
          heading: '2. Bereitstellungsprobleme und Doppelabbuchungen',
          paragraphs: [
            `Wenn ein bestätigter technischer Fehler den Zugriff auf oder den Download Ihres gekauften digitalen Produkts verhindert oder eine Doppelabbuchung vorliegt, ${contactVerb} mit Ihrer Bestellnummer für eine schnelle Lösung oder Rückerstattung.`,
          ],
        },
        {
          heading: '3. Zugriff auf digitale Inhalte und gesetzliche Rechte',
          paragraphs: [
            'Da digitale Dateien und Online-Kurse unmittelbar bereitgestellt werden, sind Rückerstattungen nach dem Download, der vollständigen Freischaltung oder wesentlichen Nutzung grundsätzlich ausgeschlossen, soweit zwingende Verbraucherschutzgesetze nichts anderes vorsehen.',
          ],
        },
        { heading: '4. Rückerstattung beantragen', paragraphs: [howToRequest('Bestellnummer')] },
      ],
    }
  }

  if (f.productType === 'physical') {
    const windowPhysical = f.refundWindow
      ? `Rückgabe- und Erstattungsanträge, die innerhalb von ${f.refundWindow} nach Zustellung eingehen, können geprüft werden, sofern der physische Artikel ungeöffnet, unbenutzt und vollständig in der Originalverpackung vorliegt.`
      : f.isLocalPreview
        ? `Rückgabe- und Erstattungsfrist: ${UNFILLED_PREVIEW_DE}.`
        : 'Rückgabe- und Erstattungsanträge, die zeitnah nach Zustellung eingehen, können geprüft werden, sofern der physische Artikel ungeöffnet, unbenutzt und vollständig in der Originalverpackung vorliegt.'
    return {
      title: 'Rückerstattungsrichtlinie',
      subtitle: `Klare Rückgabe- und Erstattungsregeln für physische Waren von ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Rückgabe- und Erstattungsfrist', paragraphs: [windowPhysical] },
        {
          heading: '2. Beschädigte, falsche oder doppelte Lieferungen',
          paragraphs: [
            `Falls Ihr Artikel beschädigt, fehlerhaft oder falsch geliefert wurde oder eine Doppelabbuchung vorliegt, bewahren Sie Verpackung und Fotos auf und ${contactVerb} mit Ihrer Bestellnummer für Ersatz oder eine vollständige Rückerstattung.`,
          ],
        },
        {
          heading: '3. Rücksendung und Prüfung',
          paragraphs: [
            'Zurückgesendete Artikel müssen im Originalzustand eingehen. Bei Rückgaben ohne Mangel trägt grundsätzlich die Käuferin oder der Käufer die Rücksendekosten; bei beschädigter, fehlerhafter oder falscher Ware übernehmen wir diese Kosten im Rahmen geltender Verbraucherschutzgesetze.',
          ],
        },
        { heading: '4. Rückerstattung beantragen', paragraphs: [howToRequest('Bestellnummer')] },
      ],
    }
  }

  // 'booking' (explicit opt-in) & 'general'
  const windowNeutral = f.refundWindow
    ? `Anträge, die innerhalb von ${f.refundWindow} ab dem ursprünglichen Kauf- oder Buchungsdatum eingehen, können geprüft werden, sofern die vereinbarte Leistung oder Lieferung noch nicht vollständig erbracht wurde.`
    : f.isLocalPreview
      ? `Erstattungsfrist: ${UNFILLED_PREVIEW_DE}.`
      : 'Anträge, die zeitnah nach dem ursprünglichen Kauf- oder Buchungsdatum eingehen, können geprüft werden, sofern die vereinbarte Leistung oder Lieferung noch nicht vollständig erbracht wurde.'
  return {
    title: 'Rückerstattungsrichtlinie',
    subtitle: `Klare Regeln für Rückerstattungen und Stornierungen auf ${f.product}.`,
    templateNotice: '',
    effectiveLabel,
    sections: [
      { heading: '1. Antragsfrist', paragraphs: [windowNeutral] },
      {
        heading: '2. Leistungsprobleme und Abrechnungsfehler',
        paragraphs: [
          `Wenn ein bestätigter technischer Fehler die Erbringung der gebuchten Leistung verhindert oder eine Doppelabbuchung vorliegt, ${contactVerb} mit Ihrer Referenznummer für eine schnelle Klärung oder Rückerstattung.`,
        ],
      },
      {
        heading: '3. Stornierung und Terminänderung',
        paragraphs: [
          `Wenn Sie vor dem geplanten Liefer- oder Ausführungstermin stornieren oder umbuchen möchten, ${contactVerb}. Es gelten die auf der Seite genannten Fristen sowie zwingendes Verbraucherschutzrecht.`,
        ],
      },
      { heading: '4. Rückerstattung beantragen', paragraphs: [howToRequest('Bestell- oder Buchungsnummer')] },
    ],
  }
}
