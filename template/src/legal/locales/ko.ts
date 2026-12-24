import type { LegalDocumentCopy, LegalDocumentKind, ResolvedLegalFields } from './types.ts'

export const UNFILLED_PREVIEW_KO = '운영자가 아직 입력하지 않았습니다'

export function buildKoreanDoc(kind: LegalDocumentKind, f: ResolvedLegalFields): LegalDocumentCopy {
  const effectiveLabel = f.effectiveDate ? `시행일: ${f.effectiveDate}` : '현재 적용 버전'
  const contactSentence = f.email
    ? `${f.email} 로 이메일을 보내 문의해 주세요.`
    : f.isLocalPreview
      ? `고객지원 이메일: ${UNFILLED_PREVIEW_KO}.`
      : '본 사이트에 안내된 연락처를 통해 문의해 주세요.'
  const contactShort = f.email
    ? `${f.email} 으로`
    : f.isLocalPreview
      ? `고객지원(${UNFILLED_PREVIEW_KO})으로`
      : '본 사이트의 문의 채널로'

  if (kind === 'privacy') {
    const collectParagraph = f.hasCommerce
      ? `${f.entity}(이하 "당사")는 계정 연락처, 결제 파트너를 통해 처리되는 주문 식별자, 핵심 기능 제공을 위해 사용자가 직접 제출하는 입력값 등 ${f.product} 운영에 필요한 최소한의 정보만 수집합니다.`
      : `${f.entity}(이하 "당사")는 기능 제공을 위해 사용자가 제출하는 입력값 및 안정적인 운영에 필요한 기본 기술 로그 등 ${f.product} 운영에 필요한 최소한의 정보만 수집합니다.`
    const useParagraph = f.hasCommerce
      ? `수집된 정보는 ${f.product} 제공 및 보안 유지, 악용 및 무단 접근 방지, 고객 문의 응대, 법적·회계적 의무 이행 목적으로만 사용됩니다.`
      : `수집된 정보는 ${f.product} 제공 및 보안 유지, 악용 방지, 문의 응대 및 관련 법령 준수 목적으로만 사용됩니다.`
    const retentionParagraph = f.hasCommerce
      ? '계정 기록과 생성 결과물은 서비스 제공 또는 법령상 보존 의무에 필요한 기간 동안만 보관합니다. 안전한 서비스 제공을 위해 검증된 클라우드, 이메일 및 결제 인프라 제공업체를 이용합니다.'
      : '제출 데이터와 운영 기록은 서비스 제공 또는 법령상 의무에 필요한 기간 동안만 보관합니다. 안정적인 운영을 위해 검증된 클라우드 인프라 제공업체를 이용합니다.'

    return {
      title: '개인정보 처리방침',
      subtitle: `${f.product}에서 개인정보를 수집·이용·보호하는 기준을 안내합니다.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. 수집하는 정보',
          paragraphs: [
            collectParagraph,
            '선택적 제품 분석 기능은 기본적으로 비활성화되어 있으며 명시적으로 설정한 경우에만 작동합니다. 당사는 개인정보를 판매하지 않습니다.',
          ],
        },
        { heading: '2. 정보 이용 목적', paragraphs: [useParagraph] },
        { heading: '3. 보관 기간 및 수탁업체', paragraphs: [retentionParagraph] },
        {
          heading: '4. 이용자 권리 및 문의처',
          paragraphs: [
            `관련 법령에 따라 이용자는 개인정보 열람, 정정, 내보내기 또는 삭제를 요청할 수 있습니다. 요청 시 ${contactSentence}`,
          ],
        },
      ],
    }
  }

  if (kind === 'terms') {
    const useSection = f.hasCommerce
      ? {
          heading: '2. 계정 보안 및 적정 이용',
          paragraphs: [
            '이용자는 로그인 자격 증명과 액세스 토큰을 안전하게 보관해야 하며, 제출하는 콘텐츠가 관련 법령 및 제3자의 지식재산권을 침해하지 않도록 해야 합니다. 과도한 자동화 남용이나 보안 통제 우회 시도는 금지됩니다.',
          ],
        }
      : {
          heading: '2. 적정 이용 안내',
          paragraphs: [
            '이용자는 서비스에 제출하는 콘텐츠가 관련 법령 및 제3자의 지식재산권을 침해하지 않도록 해야 합니다. 과도한 자동화 남용이나 보안 우회 시도는 금지됩니다.',
          ],
        }
    const orderWording =
      f.productType === 'physical'
        ? '실물 상품 및 관련 주문은 결제 화면에 표시된 가격으로 청구되며 배송 지역에 따라 세금 및 배송비가 적용될 수 있습니다. 반품 및 환불 기준은 환불 정책을 참고해 주세요.'
        : f.productType === 'digital'
          ? '디지털 콘텐츠, 강의 및 일회성 구매 상품은 결제 화면에 표시된 가격으로 청구되며 청구 지역에 따라 세금이 적용될 수 있습니다. 환불 기준은 환불 정책을 참고해 주세요.'
          : '유료 서비스, 예약 또는 일회성 구매는 결제 화면에 표시된 가격으로 청구되며 청구 지역에 따라 세금이 적용될 수 있습니다. 취소 및 환불 기준은 환불 정책을 참고해 주세요.'
    const thirdSection = f.hasCommerce
      ? { heading: '3. 주문 및 결제', paragraphs: [orderWording] }
      : {
          heading: '3. 서비스 가용성 및 변경',
          paragraphs: [
            `당사는 ${f.product}의 안정적인 제공을 위해 노력하며 필요에 따라 기능을 개선하거나 변경할 수 있습니다. 중요한 변경 사항은 본 페이지를 통해 안내합니다.`,
          ],
        }
    const lawPrefix = f.jurisdiction ? `${f.jurisdiction} 법령이 허용하는 최대 범위 내에서` : '관련 법령이 허용하는 최대 범위 내에서'

    return {
      title: '서비스 이용약관',
      subtitle: `${f.product} 이용 시 적용되는 규칙과 권리·의무를 안내합니다.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. 약관 동의',
          paragraphs: [
            `${f.entity}가 운영하는 ${f.product}에 접속하거나 이용함으로써 본 서비스 이용약관 및 개인정보 처리방침에 동의하게 됩니다.`,
          ],
        },
        useSection,
        thirdSection,
        {
          heading: '4. 면책 및 준거법',
          paragraphs: [
            `${lawPrefix} ${f.product}는 "있는 그대로" 및 "제공 가능한 상태"로 제공됩니다. 약관 관련 문의는 ${contactSentence}`,
          ],
        },
      ],
    }
  }

  // Refund policy (ko)
  const processingSentence = f.refundProcessingWindow
    ? `승인된 환불은 ${f.refundProcessingWindow} 이내에 원래 결제 수단으로 반환됩니다.`
    : f.isLocalPreview
      ? `환불 처리 기간: ${UNFILLED_PREVIEW_KO}.`
      : '승인된 환불은 결제 대행사의 표준 처리 일정에 따라 원래 결제 수단으로 반환됩니다.'

  const howToEmail = (refLabel: string) =>
    f.email
      ? `${f.email} 로 ${refLabel}와 구매일을 함께 보내주세요. ${processingSentence}`
      : f.isLocalPreview
        ? `고객지원 이메일: ${UNFILLED_PREVIEW_KO}. ${processingSentence}`
        : `본 사이트 문의 채널로 ${refLabel}와 구매일을 함께 제출해 주세요. ${processingSentence}`

  if (f.productType === 'credits') {
    const windowSentence = f.refundWindow
      ? `최초 구매일로부터 ${f.refundWindow} 이내이며 구매한 구독, 크레딧 팩 또는 일회성 상품이 실질적으로 사용되지 않은 경우 환불 심사를 요청할 수 있습니다.`
      : f.isLocalPreview
        ? `환불 요청 기간: ${UNFILLED_PREVIEW_KO}.`
        : '구매 후 합리적인 기간 이내이며 구매한 구독, 크레딧 팩 또는 일회성 상품이 실질적으로 사용되지 않은 경우 환불 심사를 요청할 수 있습니다.'
    return {
      title: '환불 정책',
      subtitle: `${f.product}의 구독, 크레딧 팩 및 일회성 구매 환불 기준을 안내합니다.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. 환불 요청 기간', paragraphs: [windowSentence] },
        {
          heading: '2. 작업 실패 및 중복 결제 처리',
          paragraphs: [
            `확인된 기술 오류로 유료 결과가 제공되지 않고 예약 크레딧이 자동 반환되지 않은 경우, 주문번호 또는 작업 ID와 함께 ${contactShort} 문의해 주시면 신속히 복구 또는 환불해 드립니다.`,
          ],
        },
        {
          heading: '3. 구독 해지 안내',
          paragraphs: [
            '정기 구독은 계정 설정에서 언제든지 자동 갱신을 해지할 수 있습니다. 해지 후에도 이미 결제된 기간 종료 시점까지 이용 권한이 유지되며, 현지 법령에 별도 규정이 있는 경우 법령을 따릅니다.',
          ],
        },
        { heading: '4. 환불 신청 방법', paragraphs: [howToEmail('주문번호')] },
      ],
    }
  }

  if (f.productType === 'digital') {
    const windowSentence = f.refundWindow
      ? `구매일로부터 ${f.refundWindow} 이내이며 구매한 디지털 콘텐츠, 강의 또는 다운로드 파일이 다운로드되거나 실질적으로 이용되지 않은 경우 환불 심사를 요청할 수 있습니다.`
      : f.isLocalPreview
        ? `환불 요청 기간: ${UNFILLED_PREVIEW_KO}.`
        : '구매 후 합리적인 기간 이내이며 구매한 디지털 콘텐츠, 강의 또는 다운로드 파일이 다운로드되거나 실질적으로 이용되지 않은 경우 환불 심사를 요청할 수 있습니다.'
    return {
      title: '환불 정책',
      subtitle: `${f.product}의 디지털 콘텐츠 및 일회성 구매 환불 기준을 안내합니다.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. 환불 요청 기간', paragraphs: [windowSentence] },
        {
          heading: '2. 제공 오류 및 중복 결제 처리',
          paragraphs: [
            `확인된 기술 오류로 구매한 디지털 콘텐츠에 접근하거나 다운로드할 수 없거나 중복 결제가 발생한 경우, 주문번호와 함께 ${contactShort} 문의해 주시면 신속히 해결 또는 환불해 드립니다.`,
          ],
        },
        {
          heading: '3. 디지털 콘텐츠 이용 및 법적 권리',
          paragraphs: [
            '디지털 파일과 온라인 강의는 즉시 제공되는 특성상 다운로드, 전체 잠금 해제 또는 실질적 이용이 시작된 이후에는 원칙적으로 단순 변심 환불이 제한됩니다. 다만 관련 소비자 보호 법령에 강행 규정이 있는 경우 법령을 따릅니다.',
          ],
        },
        { heading: '4. 환불 신청 방법', paragraphs: [howToEmail('주문번호')] },
      ],
    }
  }

  if (f.productType === 'physical') {
    const windowSentence = f.refundWindow
      ? `배송 완료일로부터 ${f.refundWindow} 이내이며 실물 상품이 미개봉·미사용 상태이고 원래 포장과 구성품이 온전한 경우 반품 및 환불을 요청할 수 있습니다.`
      : f.isLocalPreview
        ? `반품 및 환불 기간: ${UNFILLED_PREVIEW_KO}.`
        : '배송 완료 후 합리적인 기간 이내이며 실물 상품이 미개봉·미사용 상태이고 원래 포장과 구성품이 온전한 경우 반품 및 환불을 요청할 수 있습니다.'
    return {
      title: '환불 정책',
      subtitle: `${f.product}의 실물 상품 반품 및 환불 기준을 안내합니다.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. 반품 및 환불 기간', paragraphs: [windowSentence] },
        {
          heading: '2. 파손, 오배송 및 중복 결제 처리',
          paragraphs: [
            `수령한 상품이 파손·불량·오배송되었거나 중복 결제가 발생한 경우, 원래 포장과 사진을 보관한 뒤 주문번호와 함께 ${contactShort} 문의해 주시면 교환 또는 전액 환불을 진행합니다.`,
          ],
        },
        {
          heading: '3. 반품 배송 및 배송비 안내',
          paragraphs: [
            '단순 변심에 의한 반품 배송비는 일반적으로 구매자가 부담하며, 파손·불량·오배송으로 인한 교환 및 반품 배송비는 당사가 부담합니다. 관련 소비자 보호 법령이 우선 적용됩니다.',
          ],
        },
        { heading: '4. 환불 신청 방법', paragraphs: [howToEmail('주문번호')] },
      ],
    }
  }

  const windowNeutral = f.refundWindow
    ? `최초 구매 또는 예약일로부터 ${f.refundWindow} 이내이며 요청한 서비스 또는 결과물이 완료되지 않은 경우 환불 심사를 요청할 수 있습니다.`
    : f.isLocalPreview
      ? `환불 요청 기간: ${UNFILLED_PREVIEW_KO}.`
      : '구매 또는 예약 후 합리적인 기간 이내이며 요청한 서비스 또는 결과물이 완료되지 않은 경우 환불 심사를 요청할 수 있습니다.'
  return {
    title: '환불 정책',
    subtitle: `${f.product}의 서비스 및 결과물 환불·취소 기준을 안내합니다.`,
    templateNotice: '',
    effectiveLabel,
    sections: [
      { heading: '1. 환불 요청 기간', paragraphs: [windowNeutral] },
      {
        heading: '2. 제공 오류 및 중복 결제 처리',
        paragraphs: [
          `확인된 기술 문제로 서비스가 정상 제공되지 않거나 중복 결제가 발생한 경우, 주문 또는 예약 번호와 함께 ${contactShort} 문의해 주시면 신속히 처리해 드립니다.`,
        ],
      },
      {
        heading: '3. 취소 및 일정 변경',
        paragraphs: [
          `예정된 제공 또는 예약 일시 전에 취소나 일정 변경이 필요한 경우 미리 ${contactShort} 연락해 주세요. 페이지 안내 및 관련 소비자 보호 법령에 따라 처리됩니다.`,
        ],
      },
      { heading: '4. 환불 신청 방법', paragraphs: [howToEmail('주문 또는 예약 번호')] },
    ],
  }
}
