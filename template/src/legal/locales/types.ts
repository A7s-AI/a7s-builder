import type { LegalProductType } from '../config.ts'

export type LegalDocumentKind = 'privacy' | 'terms' | 'refund'

export interface LegalSection {
  heading: string
  paragraphs: string[]
}

export interface LegalDocumentCopy {
  title: string
  subtitle: string
  templateNotice: string
  effectiveLabel: string
  sections: LegalSection[]
}

export interface ResolvedLegalFields {
  readonly product: string
  readonly entity: string
  readonly email: string | null
  readonly effectiveDate: string | null
  readonly jurisdiction: string | null
  readonly refundWindow: string | null
  readonly refundProcessingWindow: string | null
  readonly hasCommerce: boolean
  readonly hasCreditsOrSubscriptions: boolean
  readonly productType: LegalProductType
  readonly isLocalPreview: boolean
}

export type LegalLocaleBuilder = (kind: LegalDocumentKind, fields: ResolvedLegalFields) => LegalDocumentCopy
