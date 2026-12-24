import type { LegalDocumentCopy, LegalDocumentKind, ResolvedLegalFields } from './types.ts'

export const UNFILLED_PREVIEW_FR = 'Pas encore renseigné par le propriétaire du site'

export function buildFrenchDoc(kind: LegalDocumentKind, f: ResolvedLegalFields): LegalDocumentCopy {
  const effectiveLabel = f.effectiveDate ? `Date d’entrée en vigueur : ${f.effectiveDate}` : 'Version en vigueur'
  const contactAction = f.email
    ? `écrivant à ${f.email}`
    : f.isLocalPreview
      ? `contactant le support (${UNFILLED_PREVIEW_FR})`
      : 'utilisant les coordonnées indiquées sur ce site'
  const contactSentence = f.email
    ? `Contactez ${f.email}`
    : f.isLocalPreview
      ? `E-mail de support : ${UNFILLED_PREVIEW_FR}`
      : 'Contactez-nous via les coordonnées indiquées sur ce site'
  const contactVerb = f.email
    ? `contactez ${f.email}`
    : f.isLocalPreview
      ? `contactez le support (${UNFILLED_PREVIEW_FR})`
      : 'contactez-nous via les coordonnées indiquées sur ce site'

  if (kind === 'privacy') {
    const collectParagraph = f.hasCommerce
      ? `${f.entity} (« nous ») collecte uniquement le strict minimum d’informations nécessaire au fonctionnement de ${f.product}, telles que les coordonnées du compte, les identifiants de commande traités par nos prestataires de paiement et les contenus que vous saisissez pour obtenir le résultat demandé.`
      : `${f.entity} (« nous ») collecte uniquement le strict minimum d’informations nécessaire au fonctionnement de ${f.product}, telles que les contenus que vous saisissez pour obtenir le résultat demandé et les journaux techniques essentiels.`
    const useParagraph = f.hasCommerce
      ? `Nous traitons ces données exclusivement pour fournir et sécuriser ${f.product}, prévenir les abus et accès non autorisés, répondre aux demandes d’assistance et respecter nos obligations légales et comptables.`
      : `Nous traitons ces données exclusivement pour fournir et sécuriser ${f.product}, prévenir les abus et accès non autorisés, répondre aux demandes d’assistance et respecter nos obligations légales.`
    const retentionParagraph = f.hasCommerce
      ? 'Les données de compte et contenus générés sont conservés uniquement pendant la durée nécessaire à la fourniture du service ou imposée par la loi. Nous faisons appel à des prestataires reconnus d’infrastructure cloud, de messagerie et de paiement.'
      : 'Les données saisies et journaux techniques sont conservés uniquement pendant la durée nécessaire à la fourniture du service ou imposée par la loi. Nous faisons appel à des prestataires reconnus d’infrastructure cloud pour assurer la fiabilité du service.'

    return {
      title: 'Politique de confidentialité',
      subtitle: `Comment ${f.product} collecte, utilise et protège vos données personnelles.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Données que nous collectons',
          paragraphs: [
            collectParagraph,
            'Les outils d’analyse facultatifs restent désactivés sauf activation explicite. Nous ne vendons aucune donnée personnelle.',
          ],
        },
        { heading: '2. Utilisation des données', paragraphs: [useParagraph] },
        { heading: '3. Conservation des données et prestataires', paragraphs: [retentionParagraph] },
        {
          heading: '4. Vos droits et contact',
          paragraphs: [
            `Selon la législation applicable, vous pouvez demander l’accès, la rectification, l’exportation ou la suppression de vos données personnelles en ${contactAction}.`,
          ],
        },
      ],
    }
  }

  if (kind === 'terms') {
    const useSection = f.hasCommerce
      ? {
          heading: '2. Comptes et utilisation acceptable',
          paragraphs: [
            'Vous êtes responsable de la confidentialité de vos identifiants et de la conformité légale des contenus que vous soumettez, y compris au regard des droits de propriété intellectuelle de tiers. Tout abus automatisé, extraction excessive ou tentative de contournement des mesures de sécurité est interdit.',
          ],
        }
      : {
          heading: '2. Utilisation acceptable',
          paragraphs: [
            'Vous êtes responsable de la conformité légale des contenus que vous soumettez, y compris au regard des droits de propriété intellectuelle de tiers. Tout abus automatisé, extraction excessive ou tentative de contournement des mesures de sécurité est interdit.',
          ],
        }
    const orderWording =
      f.productType === 'physical'
        ? 'Les produits physiques et commandes associées sont facturés aux tarifs affichés lors du paiement. Des taxes et frais de livraison peuvent s’appliquer selon votre adresse de livraison. Consultez notre Politique de remboursement pour les conditions de retour et de remboursement.'
        : f.productType === 'digital'
          ? 'Les contenus numériques, cours et achats ponctuels sont facturés aux tarifs affichés lors du paiement. Les taxes applicables dépendent de votre adresse de facturation. Consultez notre Politique de remboursement pour connaître les conditions d’éligibilité.'
          : 'Les services payants, réservations et achats ponctuels sont facturés aux tarifs affichés lors du paiement. Les taxes applicables dépendent de votre adresse de facturation. Consultez notre Politique de remboursement pour les conditions d’annulation et de remboursement.'
    const thirdSection = f.hasCommerce
      ? { heading: '3. Commandes et paiements', paragraphs: [orderWording] }
      : {
          heading: '3. Disponibilité du service et mises à jour',
          paragraphs: [
            `Nous nous efforçons de maintenir ${f.product} fiable et disponible, et pouvons mettre à jour ou améliorer certaines fonctionnalités. En cas de modification substantielle, les conditions actualisées seront publiées sur cette page.`,
          ],
        }
    const lawClause = f.jurisdiction ? `par le droit de ${f.jurisdiction}` : 'par la loi applicable'

    return {
      title: 'Conditions d’utilisation',
      subtitle: `Règles régissant votre accès et votre utilisation de ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Acceptation des conditions',
          paragraphs: [
            `En accédant à ${f.product}, exploité par ${f.entity}, ou en l’utilisant, vous acceptez les présentes Conditions d’utilisation ainsi que notre Politique de confidentialité.`,
          ],
        },
        useSection,
        thirdSection,
        {
          heading: '4. Clause de non-responsabilité et droit applicable',
          paragraphs: [
            `${f.product} est fourni « en l’état » et « selon disponibilité » dans toute la mesure autorisée ${lawClause}. ${contactSentence} pour toute question relative à ces conditions.`,
          ],
        },
      ],
    }
  }

  // Refund policy (fr)
  const processing = f.refundProcessingWindow
    ? `Les remboursements approuvés sont reversés sur le moyen de paiement initial sous ${f.refundProcessingWindow}.`
    : f.isLocalPreview
      ? `Délai de traitement du remboursement : ${UNFILLED_PREVIEW_FR}.`
      : 'Les remboursements approuvés sont reversés sur le moyen de paiement initial selon les délais habituels du prestataire de paiement.'

  const howToRequest = (refPhrase: string) =>
    f.email
      ? `Envoyez un e-mail à ${f.email} en indiquant votre ${refPhrase} et la date d’achat. ${processing}`
      : f.isLocalPreview
        ? `E-mail de support : ${UNFILLED_PREVIEW_FR}. ${processing}`
        : `Transmettez votre ${refPhrase} et la date d’achat via les coordonnées indiquées sur ce site. ${processing}`

  if (f.productType === 'credits') {
    const windowCredits = f.refundWindow
      ? `Les demandes présentées dans un délai de ${f.refundWindow} à compter de la date d’achat initiale peuvent être examinées lorsque l’abonnement, le pack de crédits ou l’achat ponctuel n’a pas été substantiellement consommé.`
      : f.isLocalPreview
        ? `Délai de demande de remboursement : ${UNFILLED_PREVIEW_FR}.`
        : 'Les demandes présentées rapidement après la date d’achat initiale peuvent être examinées lorsque l’abonnement, le pack de crédits ou l’achat ponctuel n’a pas été substantiellement consommé.'
    return {
      title: 'Politique de remboursement',
      subtitle: `Règles claires pour les abonnements, packs de crédits et achats ponctuels sur ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Délai d’éligibilité', paragraphs: [windowCredits] },
        {
          heading: '2. Échecs techniques et erreurs de facturation',
          paragraphs: [
            `Si un incident technique confirmé empêche la livraison d’un résultat payant et que les crédits réservés ne sont pas libérés automatiquement, ${contactVerb} avec votre numéro de commande ou de tâche pour obtenir un rétablissement de crédits ou un remboursement.`,
          ],
        },
        {
          heading: '3. Annulation d’abonnement',
          paragraphs: [
            'Vous pouvez résilier tout abonnement récurrent à tout moment depuis les paramètres de votre compte. L’accès demeure actif jusqu’à la fin de la période déjà réglée, sauf remboursement au prorata exigé par la loi locale.',
          ],
        },
        {
          heading: '4. Comment demander un remboursement',
          paragraphs: [
            f.email
              ? `Envoyez un e-mail à ${f.email} depuis l’adresse associée à votre compte en précisant votre numéro de commande et la date d’achat. ${processing}`
              : f.isLocalPreview
                ? `E-mail de support : ${UNFILLED_PREVIEW_FR}. ${processing}`
                : `Transmettez votre numéro de commande et la date d’achat via les coordonnées indiquées sur ce site. ${processing}`,
          ],
        },
      ],
    }
  }

  if (f.productType === 'digital') {
    const windowDigital = f.refundWindow
      ? `Les demandes présentées dans un délai de ${f.refundWindow} à compter de la date d’achat peuvent être examinées lorsque le contenu numérique, le cours ou le fichier téléchargeable n’a pas été téléchargé, débloqué ni substantiellement consulté.`
      : f.isLocalPreview
        ? `Délai de demande de remboursement : ${UNFILLED_PREVIEW_FR}.`
        : 'Les demandes présentées rapidement après la date d’achat peuvent être examinées lorsque le contenu numérique, le cours ou le fichier téléchargeable n’a pas été téléchargé, débloqué ni substantiellement consulté.'
    return {
      title: 'Politique de remboursement',
      subtitle: `Règles claires de remboursement pour les contenus numériques et achats ponctuels sur ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Délai d’éligibilité', paragraphs: [windowDigital] },
        {
          heading: '2. Problèmes d’accès et doubles facturations',
          paragraphs: [
            `Si une erreur technique confirmée empêche l’accès ou le téléchargement de votre produit numérique, ou en cas de double facturation, ${contactVerb} avec votre numéro de commande pour une résolution rapide ou un remboursement.`,
          ],
        },
        {
          heading: '3. Accès au contenu numérique et droits légaux',
          paragraphs: [
            'Les fichiers numériques et cours en ligne étant livrés immédiatement, les remboursements ne s’appliquent généralement plus une fois le contenu téléchargé, entièrement débloqué ou substantiellement utilisé, sauf disposition impérative du droit de la consommation.',
          ],
        },
        { heading: '4. Comment demander un remboursement', paragraphs: [howToRequest('numéro de commande')] },
      ],
    }
  }

  if (f.productType === 'physical') {
    const windowPhysical = f.refundWindow
      ? `Les demandes de retour et de remboursement présentées dans un délai de ${f.refundWindow} après réception peuvent être examinées lorsque l’article physique reste non ouvert, inutilisé et dans son emballage d’origine complet.`
      : f.isLocalPreview
        ? `Délai de retour et de remboursement : ${UNFILLED_PREVIEW_FR}.`
        : 'Les demandes de retour et de remboursement présentées rapidement après réception peuvent être examinées lorsque l’article physique reste non ouvert, inutilisé et dans son emballage d’origine complet.'
    return {
      title: 'Politique de remboursement',
      subtitle: `Règles claires de retour et de remboursement pour les produits physiques commandés sur ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Délai de retour et de remboursement', paragraphs: [windowPhysical] },
        {
          heading: '2. Articles endommagés, erronés ou commandes en double',
          paragraphs: [
            `Si votre article arrive endommagé, défectueux ou non conforme, ou en cas de double facturation, conservez l’emballage et des photos puis ${contactVerb} avec votre numéro de commande pour un remplacement ou un remboursement intégral.`,
          ],
        },
        {
          heading: '3. Frais de retour et vérification',
          paragraphs: [
            'Les articles retournés doivent être renvoyés dans leur état d’origine. Les frais de retour sont généralement à la charge de l’acheteur en cas de rétractation sans défaut, et pris en charge par nos soins pour tout article endommagé, défectueux ou erroné, sous réserve des lois locales de protection des consommateurs.',
          ],
        },
        { heading: '4. Comment demander un remboursement', paragraphs: [howToRequest('numéro de commande')] },
      ],
    }
  }

  // 'booking' (explicit opt-in) & 'general'
  const windowNeutral = f.refundWindow
    ? `Les demandes présentées dans un délai de ${f.refundWindow} à compter de la date d’achat ou de réservation initiale peuvent être examinées lorsque le service ou livrable demandé n’a pas encore été entièrement fourni.`
    : f.isLocalPreview
      ? `Délai de demande de remboursement : ${UNFILLED_PREVIEW_FR}.`
      : 'Les demandes présentées rapidement après la date d’achat ou de réservation initiale peuvent être examinées lorsque le service ou livrable demandé n’a pas encore été entièrement fourni.'
  return {
    title: 'Politique de remboursement',
    subtitle: `Règles claires de remboursement et d’annulation pour les services sur ${f.product}.`,
    templateNotice: '',
    effectiveLabel,
    sections: [
      { heading: '1. Délai d’éligibilité', paragraphs: [windowNeutral] },
      {
        heading: '2. Incidents de service et erreurs de facturation',
        paragraphs: [
          `Si un incident technique confirmé empêche la fourniture du service demandé ou si vous constatez une double facturation, ${contactVerb} avec votre référence pour une résolution rapide ou un remboursement.`,
        ],
      },
      {
        heading: '3. Annulations et reprogrammation',
        paragraphs: [
          `Si vous devez annuler ou reporter avant la prestation ou le créneau prévu, ${contactVerb}. Les préavis indiqués sur la page et la réglementation locale sur la protection des consommateurs s’appliquent.`,
        ],
      },
      { heading: '4. Comment demander un remboursement', paragraphs: [howToRequest('référence de commande ou de réservation')] },
    ],
  }
}
