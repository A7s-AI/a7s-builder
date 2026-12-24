import type { LegalDocumentCopy, LegalDocumentKind, ResolvedLegalFields } from './types.ts'

export const UNFILLED_PREVIEW_EN = 'Not yet filled in by the store owner'

export function buildEnglishDoc(kind: LegalDocumentKind, f: ResolvedLegalFields): LegalDocumentCopy {
  const effectiveLabel = f.effectiveDate ? `Effective Date: ${f.effectiveDate}` : 'Current version'
  const contactAction = f.email
    ? `emailing ${f.email}`
    : f.isLocalPreview
      ? `contacting support (${UNFILLED_PREVIEW_EN})`
      : 'reaching out through the contact options listed on this site'
  const contactSentence = f.email
    ? `Contact ${f.email}`
    : f.isLocalPreview
      ? `Support email: ${UNFILLED_PREVIEW_EN}`
      : 'Contact us through the contact options listed on this site'

  if (kind === 'privacy') {
    const collectParagraph = f.hasCommerce
      ? `${f.entity} ("we", "us") collects only the minimum information required to operate ${f.product}, such as account contact details, order identifiers processed through our payment partners, and user-submitted inputs needed to deliver requested results.`
      : `${f.entity} ("we", "us") collects only the minimum information required to operate ${f.product}, such as user-submitted inputs needed to deliver requested results and essential operational logs.`
    const useParagraph = f.hasCommerce
      ? `We process data strictly to provide and secure ${f.product}, prevent abuse and unauthorized access, respond to support inquiries, and meet legal or accounting obligations.`
      : `We process data strictly to provide and secure ${f.product}, prevent abuse and unauthorized access, respond to support inquiries, and meet applicable legal obligations.`
    const retentionParagraph = f.hasCommerce
      ? 'Account records and generated outputs are retained only for as long as needed to deliver the service or meet applicable legal requirements. We rely on vetted cloud infrastructure, email, and payment service providers to operate the service securely.'
      : 'Submitted inputs and operational records are retained only for as long as needed to deliver the service or meet applicable legal requirements. We rely on vetted cloud infrastructure providers to keep the service reliable and secure.'

    return {
      title: 'Privacy Policy',
      subtitle: `How ${f.product} collects, uses, and protects personal data.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Information We Collect',
          paragraphs: [
            collectParagraph,
            'Optional product analytics remain disabled unless explicitly enabled. We do not sell personal data.',
          ],
        },
        { heading: '2. How We Use Information', paragraphs: [useParagraph] },
        { heading: '3. Data Retention & Service Providers', paragraphs: [retentionParagraph] },
        {
          heading: '4. Your Rights & Contact',
          paragraphs: [
            `Depending on your jurisdiction, you may request access, correction, export, or deletion of your personal data by ${contactAction}.`,
          ],
        },
      ],
    }
  }

  if (kind === 'terms') {
    const useSection = f.hasCommerce
      ? {
          heading: '2. Accounts & Acceptable Use',
          paragraphs: [
            'You are responsible for keeping your credentials secure and ensuring that content you submit complies with applicable law and third-party intellectual property rights. Automated abuse, scraping beyond published rate limits, or attempts to bypass security controls are prohibited.',
          ],
        }
      : {
          heading: '2. Acceptable Use',
          paragraphs: [
            'You are responsible for ensuring that content you submit complies with applicable law and third-party intellectual property rights. Automated abuse, scraping beyond published rate limits, or attempts to bypass security controls are prohibited.',
          ],
        }
    const orderWording =
      f.productType === 'physical'
        ? 'Physical goods and related orders are billed according to the pricing displayed at checkout. Applicable taxes and shipping fees may apply based on your delivery address. See our Refund Policy for return and refund eligibility.'
        : f.productType === 'digital'
          ? 'Digital products, courses, and one-time purchases are billed according to the pricing displayed at checkout. Applicable taxes may apply based on your billing address. See our Refund Policy for refund eligibility.'
          : 'Paid services, bookings, or one-time purchases are billed according to the pricing displayed at checkout. Applicable taxes may apply based on your billing address. See our Refund Policy for cancellation and refund eligibility.'
    const thirdSection = f.hasCommerce
      ? { heading: '3. Orders & Payments', paragraphs: [orderWording] }
      : {
          heading: '3. Service Availability & Updates',
          paragraphs: [
            `We strive to keep ${f.product} reliable and available, and we may update, improve, or modify features over time. When material changes affect how the service works, we will share updated terms on this page.`,
          ],
        }
    const lawClause = f.jurisdiction ? `under ${f.jurisdiction} law` : 'under applicable law'

    return {
      title: 'Terms of Service',
      subtitle: `Conditions governing your access to and use of ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Acceptance of Terms',
          paragraphs: [
            `By accessing or using ${f.product}, operated by ${f.entity}, you agree to these Terms of Service and our Privacy Policy.`,
          ],
        },
        useSection,
        thirdSection,
        {
          heading: '4. Disclaimers & Liability',
          paragraphs: [
            `${f.product} is provided on an "as is" and "as available" basis to the maximum extent permitted ${lawClause}. ${contactSentence} for questions about these terms.`,
          ],
        },
      ],
    }
  }

  // Refund policy (en)
  const processing = f.refundProcessingWindow
    ? `Approved refunds are returned to the original payment method within ${f.refundProcessingWindow}.`
    : f.isLocalPreview
      ? `Refund processing time: ${UNFILLED_PREVIEW_EN}.`
      : 'Approved refunds are returned to the original payment method according to standard payment processor timelines.'

  const contactVerb = f.email
    ? `contact ${f.email}`
    : f.isLocalPreview
      ? `contact support (${UNFILLED_PREVIEW_EN})`
      : 'contact us through the contact options listed on this site'

  const howToRequest = (refPhrase: string) =>
    f.email
      ? `Email ${f.email} with your ${refPhrase} and purchase date. ${processing}`
      : f.isLocalPreview
        ? `Support email: ${UNFILLED_PREVIEW_EN}. ${processing}`
        : `Submit your ${refPhrase} and purchase date through the contact options listed on this site. ${processing}`

  if (f.productType === 'credits') {
    const windowCredits = f.refundWindow
      ? `Requests submitted within ${f.refundWindow} of the initial purchase date are eligible for review when the purchased subscription, credit pack, or one-time product has not been substantially consumed.`
      : f.isLocalPreview
        ? `Refund eligibility window: ${UNFILLED_PREVIEW_EN}.`
        : 'Requests submitted promptly after the initial purchase date are eligible for review when the purchased subscription, credit pack, or one-time product has not been substantially consumed.'
    return {
      title: 'Refund Policy',
      subtitle: `Clear guidelines for subscriptions, credit packs, and one-time purchases on ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Eligibility Window', paragraphs: [windowCredits] },
        {
          heading: '2. Failed Tasks & Billing Errors',
          paragraphs: [
            `If a confirmed technical failure prevents delivery of a paid output and reserved credits are not automatically released, ${contactVerb} with your order or task reference for prompt credit restoration or refund.`,
          ],
        },
        {
          heading: '3. Subscription Cancellation',
          paragraphs: [
            'You may cancel recurring subscriptions at any time from your account settings. Access continues through the end of the current paid billing period unless a prorated refund is required by local law.',
          ],
        },
        {
          heading: '4. How to Request a Refund',
          paragraphs: [
            f.email
              ? `Email ${f.email} from your account email address with your order ID and purchase date. ${processing}`
              : f.isLocalPreview
                ? `Support email: ${UNFILLED_PREVIEW_EN}. ${processing}`
                : `Submit your order ID and purchase date through the contact options listed on this site. ${processing}`,
          ],
        },
      ],
    }
  }

  if (f.productType === 'digital') {
    const windowDigital = f.refundWindow
      ? `Requests submitted within ${f.refundWindow} of the purchase date are eligible for review when the purchased digital content, course, or downloadable file has not been downloaded, unlocked, or substantially consumed.`
      : f.isLocalPreview
        ? `Refund eligibility window: ${UNFILLED_PREVIEW_EN}.`
        : 'Requests submitted promptly after the purchase date are eligible for review when the purchased digital content, course, or downloadable file has not been downloaded, unlocked, or substantially consumed.'
    return {
      title: 'Refund Policy',
      subtitle: `Clear refund guidelines for digital content and one-time purchases on ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Eligibility Window', paragraphs: [windowDigital] },
        {
          heading: '2. Delivery Issues & Duplicate Charges',
          paragraphs: [
            `If a confirmed technical error prevents access to or download of your purchased digital item, or if you notice a duplicate charge, ${contactVerb} with your order ID for prompt resolution or refund.`,
          ],
        },
        {
          heading: '3. Digital Content Access & Statutory Rights',
          paragraphs: [
            'Because digital files and online courses are delivered immediately, refunds generally do not apply once the item has been downloaded, fully unlocked, or substantially accessed, except where required by applicable consumer protection law.',
          ],
        },
        { heading: '4. How to Request a Refund', paragraphs: [howToRequest('order ID')] },
      ],
    }
  }

  if (f.productType === 'physical') {
    const windowPhysical = f.refundWindow
      ? `Return and refund requests submitted within ${f.refundWindow} of delivery are eligible for review when the physical item remains unopened, unused, and in its original packaging with all accessories.`
      : f.isLocalPreview
        ? `Return and refund window: ${UNFILLED_PREVIEW_EN}.`
        : 'Return and refund requests submitted promptly after delivery are eligible for review when the physical item remains unopened, unused, and in its original packaging with all accessories.'
    return {
      title: 'Refund Policy',
      subtitle: `Clear return and refund guidelines for physical goods ordered from ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Return & Refund Window', paragraphs: [windowPhysical] },
        {
          heading: '2. Damaged, Incorrect, or Duplicate Orders',
          paragraphs: [
            `If your item arrives damaged, defective, or incorrect, or if you notice a duplicate charge, keep the original packaging and photos and ${contactVerb} with your order ID for a replacement or full refund.`,
          ],
        },
        {
          heading: '3. Return Shipping & Inspection',
          paragraphs: [
            'Returned items must be shipped back in original condition. Return shipping costs are generally covered by the buyer for change-of-mind returns, and covered by us for damaged, defective, or wrong items, subject to local consumer protection laws.',
          ],
        },
        { heading: '4. How to Request a Refund', paragraphs: [howToRequest('order ID')] },
      ],
    }
  }

  // 'booking' (explicit opt-in) & 'general' (legacy < 1.8.0 zero-drift default)
  const windowNeutral = f.refundWindow
    ? `Requests submitted within ${f.refundWindow} of the initial purchase or booking date are eligible for review when the requested service or digital deliverable has not been fully delivered or completed.`
    : f.isLocalPreview
      ? `Refund eligibility window: ${UNFILLED_PREVIEW_EN}.`
      : 'Requests submitted promptly after the initial purchase or booking date are eligible for review when the requested service or digital deliverable has not been fully delivered or completed.'
  return {
    title: 'Refund Policy',
    subtitle: `Clear guidelines for service and deliverable refunds on ${f.product}.`,
    templateNotice: '',
    effectiveLabel,
    sections: [
      { heading: '1. Eligibility Window', paragraphs: [windowNeutral] },
      {
        heading: '2. Service Issues & Billing Errors',
        paragraphs: [
          `If a confirmed technical issue prevents delivery of your requested service or you notice a duplicate charge, ${contactVerb} with your reference details for prompt resolution or refund.`,
        ],
      },
      {
        heading: '3. Cancellations & Rescheduling',
        paragraphs: [
          `Please ${contactVerb} before your scheduled delivery or appointment if you need to cancel or reschedule. Any applicable notice period or local consumer protection rules will apply.`,
        ],
      },
      { heading: '4. How to Request a Refund', paragraphs: [howToRequest('order or booking reference')] },
    ],
  }
}
