import type { LegalDocumentCopy, LegalDocumentKind, ResolvedLegalFields } from './types.ts'

export const UNFILLED_PREVIEW_PT = 'Ainda não preenchido pelo responsável pelo site'

export function buildPortugueseDoc(kind: LegalDocumentKind, f: ResolvedLegalFields): LegalDocumentCopy {
  const effectiveLabel = f.effectiveDate ? `Data de vigência: ${f.effectiveDate}` : 'Versão atual'
  const contactAction = f.email
    ? `enviando um e-mail para ${f.email}`
    : f.isLocalPreview
      ? `entrando em contato com o suporte (${UNFILLED_PREVIEW_PT})`
      : 'utilizando os canais de contato indicados neste site'
  const contactSentence = f.email
    ? `Entre em contato pelo e-mail ${f.email}`
    : f.isLocalPreview
      ? `E-mail de suporte: ${UNFILLED_PREVIEW_PT}`
      : 'Entre em contato pelos canais indicados neste site'
  const contactVerb = f.email
    ? `envie um e-mail para ${f.email}`
    : f.isLocalPreview
      ? `fale com o suporte (${UNFILLED_PREVIEW_PT})`
      : 'entre em contato pelos canais indicados neste site'

  if (kind === 'privacy') {
    const collectParagraph = f.hasCommerce
      ? `${f.entity} (“nós”) coleta apenas o mínimo necessário para operar ${f.product}, como dados de contato da conta, identificadores de pedido processados pelos nossos parceiros de pagamento e informações enviadas por você para entregar os resultados solicitados.`
      : `${f.entity} (“nós”) coleta apenas o mínimo necessário para operar ${f.product}, como informações enviadas por você para entregar os resultados solicitados e registros técnicos essenciais de operação.`
    const useParagraph = f.hasCommerce
      ? `Tratamos esses dados estritamente para fornecer e proteger ${f.product}, prevenir abusos e acessos não autorizados, responder a solicitações de suporte e cumprir obrigações legais e contábeis.`
      : `Tratamos esses dados estritamente para fornecer e proteger ${f.product}, prevenir abusos e acessos não autorizados, responder a solicitações de suporte e cumprir obrigações legais aplicáveis.`
    const retentionParagraph = f.hasCommerce
      ? 'Registros de conta e resultados gerados são mantidos apenas pelo tempo necessário para prestar o serviço ou cumprir exigências legais. Contamos com fornecedores confiáveis de infraestrutura em nuvem, e-mail e pagamento.'
      : 'Dados enviados e registros operacionais são mantidos apenas pelo tempo necessário para prestar o serviço ou cumprir exigências legais. Contamos com fornecedores confiáveis de infraestrutura em nuvem para manter o serviço seguro e estável.'

    return {
      title: 'Política de Privacidade',
      subtitle: `Como ${f.product} coleta, utiliza e protege seus dados pessoais.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Informações que coletamos',
          paragraphs: [
            collectParagraph,
            'Ferramentas opcionais de análise de produto permanecem desativadas salvo ativação explícita. Não vendemos dados pessoais.',
          ],
        },
        { heading: '2. Como usamos as informações', paragraphs: [useParagraph] },
        { heading: '3. Retenção de dados e fornecedores', paragraphs: [retentionParagraph] },
        {
          heading: '4. Seus direitos e contato',
          paragraphs: [
            `Conforme a legislação aplicável, você pode solicitar acesso, correção, exportação ou exclusão dos seus dados pessoais ${contactAction}.`,
          ],
        },
      ],
    }
  }

  if (kind === 'terms') {
    const useSection = f.hasCommerce
      ? {
          heading: '2. Contas e uso aceitável',
          paragraphs: [
            'Você é responsável por manter suas credenciais seguras e garantir que todo conteúdo enviado esteja em conformidade com a lei aplicável e os direitos de propriedade intelectual de terceiros. São proibidos abusos automatizados, extração excessiva ou tentativas de contornar controles de segurança.',
          ],
        }
      : {
          heading: '2. Uso aceitável',
          paragraphs: [
            'Você é responsável por garantir que todo conteúdo enviado esteja em conformidade com a lei aplicável e os direitos de propriedade intelectual de terceiros. São proibidos abusos automatizados, extração excessiva ou tentativas de contornar controles de segurança.',
          ],
        }
    const orderWording =
      f.productType === 'physical'
        ? 'Produtos físicos e pedidos relacionados são cobrados conforme os preços exibidos no checkout. Impostos e frete podem ser aplicados conforme o endereço de entrega. Consulte nossa Política de Reembolso para regras de devolução e reembolso.'
        : f.productType === 'digital'
          ? 'Conteúdos digitais, cursos e compras únicas são cobrados conforme os preços exibidos no checkout. Impostos aplicáveis variam conforme o endereço de cobrança. Consulte nossa Política de Reembolso para critérios de reembolso.'
          : 'Serviços pagos, reservas ou compras únicas são cobrados conforme os preços exibidos no checkout. Impostos aplicáveis variam conforme o endereço de cobrança. Consulte nossa Política de Reembolso para regras de cancelamento e reembolso.'
    const thirdSection = f.hasCommerce
      ? { heading: '3. Pedidos e pagamentos', paragraphs: [orderWording] }
      : {
          heading: '3. Disponibilidade do serviço e atualizações',
          paragraphs: [
            `Buscamos manter ${f.product} confiável e disponível, podendo atualizar ou aprimorar recursos ao longo do tempo. Quando houver alterações relevantes, publicaremos os termos atualizados nesta página.`,
          ],
        }
    const lawClause = f.jurisdiction ? `pelas leis de ${f.jurisdiction}` : 'pela legislação aplicável'

    return {
      title: 'Termos de Serviço',
      subtitle: `Condições que regem o acesso e o uso de ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Aceitação dos termos',
          paragraphs: [
            `Ao acessar ou utilizar ${f.product}, operado por ${f.entity}, você concorda com estes Termos de Serviço e com nossa Política de Privacidade.`,
          ],
        },
        useSection,
        thirdSection,
        {
          heading: '4. Isenção de responsabilidade e lei aplicável',
          paragraphs: [
            `${f.product} é fornecido “no estado em que se encontra” e “conforme disponibilidade” na máxima extensão permitida ${lawClause}. ${contactSentence} em caso de dúvidas sobre estes termos.`,
          ],
        },
      ],
    }
  }

  // Refund policy (pt)
  const processing = f.refundProcessingWindow
    ? `Reembolsos aprovados são estornados para o método de pagamento original em até ${f.refundProcessingWindow}.`
    : f.isLocalPreview
      ? `Prazo de processamento do reembolso: ${UNFILLED_PREVIEW_PT}.`
      : 'Reembolsos aprovados são estornados para o método de pagamento original conforme os prazos padrão do processador de pagamentos.'

  const howToRequest = (refPhrase: string) =>
    f.email
      ? `Envie um e-mail para ${f.email} com seu ${refPhrase} e a data da compra. ${processing}`
      : f.isLocalPreview
        ? `E-mail de suporte: ${UNFILLED_PREVIEW_PT}. ${processing}`
        : `Envie seu ${refPhrase} e a data da compra pelos canais de contato indicados neste site. ${processing}`

  if (f.productType === 'credits') {
    const windowCredits = f.refundWindow
      ? `Solicitações enviadas em até ${f.refundWindow} após a data da compra inicial podem ser analisadas quando a assinatura, o pacote de créditos ou o produto único não tiver sido substancialmente consumido.`
      : f.isLocalPreview
        ? `Prazo para solicitação de reembolso: ${UNFILLED_PREVIEW_PT}.`
        : 'Solicitações enviadas logo após a data da compra inicial podem ser analisadas quando a assinatura, o pacote de créditos ou o produto único não tiver sido substancialmente consumido.'
    return {
      title: 'Política de Reembolso',
      subtitle: `Regras claras para assinaturas, pacotes de créditos e compras únicas em ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Prazo de elegibilidade', paragraphs: [windowCredits] },
        {
          heading: '2. Falhas técnicas e erros de cobrança',
          paragraphs: [
            `Se uma falha técnica confirmada impedir a entrega de um resultado pago e os créditos reservados não forem devolvidos automaticamente, ${contactVerb} com seu número de pedido ou tarefa para reposição de créditos ou reembolso.`,
          ],
        },
        {
          heading: '3. Cancelamento de assinatura',
          paragraphs: [
            'Você pode cancelar assinaturas recorrentes a qualquer momento nas configurações da sua conta. O acesso continua ativo até o fim do período já pago, salvo exigência legal de reembolso proporcional.',
          ],
        },
        {
          heading: '4. Como solicitar reembolso',
          paragraphs: [
            f.email
              ? `Envie um e-mail para ${f.email} a partir do endereço vinculado à sua conta com o número do pedido e a data da compra. ${processing}`
              : f.isLocalPreview
                ? `E-mail de suporte: ${UNFILLED_PREVIEW_PT}. ${processing}`
                : `Envie o número do pedido e a data da compra pelos canais de contato indicados neste site. ${processing}`,
          ],
        },
      ],
    }
  }

  if (f.productType === 'digital') {
    const windowDigital = f.refundWindow
      ? `Solicitações enviadas em até ${f.refundWindow} após a data da compra podem ser analisadas quando o conteúdo digital, curso ou arquivo para download ainda não tiver sido baixado, desbloqueado nem substancialmente consumido.`
      : f.isLocalPreview
        ? `Prazo para solicitação de reembolso: ${UNFILLED_PREVIEW_PT}.`
        : 'Solicitações enviadas logo após a data da compra podem ser analisadas quando o conteúdo digital, curso ou arquivo para download ainda não tiver sido baixado, desbloqueado nem substancialmente consumido.'
    return {
      title: 'Política de Reembolso',
      subtitle: `Regras claras de reembolso para conteúdos digitais e compras únicas em ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Prazo de elegibilidade', paragraphs: [windowDigital] },
        {
          heading: '2. Problemas de entrega e cobranças duplicadas',
          paragraphs: [
            `Se um erro técnico confirmado impedir o acesso ou download do seu item digital comprado, ou se houver cobrança duplicada, ${contactVerb} com o número do pedido para solução rápida ou reembolso.`,
          ],
        },
        {
          heading: '3. Acesso a conteúdo digital e direitos legais',
          paragraphs: [
            'Como arquivos digitais e cursos on-line são entregues imediatamente, reembolsos em geral não se aplicam após o download, desbloqueio completo ou consumo substancial, exceto quando exigido pelas leis de proteção ao consumidor.',
          ],
        },
        { heading: '4. Como solicitar reembolso', paragraphs: [howToRequest('número do pedido')] },
      ],
    }
  }

  if (f.productType === 'physical') {
    const windowPhysical = f.refundWindow
      ? `Solicitações de devolução e reembolso enviadas em até ${f.refundWindow} após o recebimento podem ser analisadas quando o produto físico permanecer fechado, sem uso e na embalagem original com todos os acessórios.`
      : f.isLocalPreview
        ? `Prazo de devolução e reembolso: ${UNFILLED_PREVIEW_PT}.`
        : 'Solicitações de devolução e reembolso enviadas logo após o recebimento podem ser analisadas quando o produto físico permanecer fechado, sem uso e na embalagem original com todos os acessórios.'
    return {
      title: 'Política de Reembolso',
      subtitle: `Regras claras de devolução e reembolso para produtos físicos comprados em ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Prazo de devolução e reembolso', paragraphs: [windowPhysical] },
        {
          heading: '2. Itens danificados, incorretos ou cobranças duplicadas',
          paragraphs: [
            `Se o produto chegar danificado, com defeito ou incorreto, ou houver cobrança duplicada, guarde a embalagem e fotos e ${contactVerb} com o número do pedido para substituição ou reembolso integral.`,
          ],
        },
        {
          heading: '3. Envio de devolução e inspeção',
          paragraphs: [
            'Itens devolvidos devem ser remetidos na condição original. O frete de devolução é geralmente responsabilidade do comprador em devoluções sem defeito, e custeado por nós em caso de item danificado, defeituoso ou errado, conforme as leis locais de defesa do consumidor.',
          ],
        },
        { heading: '4. Como solicitar reembolso', paragraphs: [howToRequest('número do pedido')] },
      ],
    }
  }

  // 'booking' (explicit opt-in) & 'general'
  const windowNeutral = f.refundWindow
    ? `Solicitações enviadas em até ${f.refundWindow} após a data da compra ou reserva inicial podem ser analisadas quando o serviço ou entregável solicitado ainda não tiver sido totalmente concluído.`
    : f.isLocalPreview
      ? `Prazo para solicitação de reembolso: ${UNFILLED_PREVIEW_PT}.`
      : 'Solicitações enviadas logo após a data da compra ou reserva inicial podem ser analisadas quando o serviço ou entregável solicitado ainda não tiver sido totalmente concluído.'
  return {
    title: 'Política de Reembolso',
    subtitle: `Regras claras de reembolso e cancelamento para serviços e entregáveis em ${f.product}.`,
    templateNotice: '',
    effectiveLabel,
    sections: [
      { heading: '1. Prazo de elegibilidade', paragraphs: [windowNeutral] },
      {
        heading: '2. Problemas no serviço e erros de cobrança',
        paragraphs: [
          `Se uma falha técnica confirmada impedir a entrega do serviço solicitado ou se houver cobrança duplicada, ${contactVerb} com sua referência para solução rápida ou reembolso.`,
        ],
      },
      {
        heading: '3. Cancelamentos e reagendamento',
        paragraphs: [
          `Se precisar cancelar ou reagendar antes da entrega ou data prevista, ${contactVerb}. Aplicam-se os prazos de aviso informados na página e as normas locais de proteção ao consumidor.`,
        ],
      },
      { heading: '4. Como solicitar reembolso', paragraphs: [howToRequest('referência de pedido ou reserva')] },
    ],
  }
}
