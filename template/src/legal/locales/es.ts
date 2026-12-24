import type { LegalDocumentCopy, LegalDocumentKind, ResolvedLegalFields } from './types.ts'

export const UNFILLED_PREVIEW_ES = 'Aún no completado por el titular del sitio'

export function buildSpanishDoc(kind: LegalDocumentKind, f: ResolvedLegalFields): LegalDocumentCopy {
  const effectiveLabel = f.effectiveDate ? `Fecha de entrada en vigor: ${f.effectiveDate}` : 'Versión vigente'
  const contactAction = f.email
    ? `escribiendo a ${f.email}`
    : f.isLocalPreview
      ? `contactando al soporte (${UNFILLED_PREVIEW_ES})`
      : 'utilizando los medios de contacto publicados en este sitio'
  const contactSentence = f.email
    ? `Contacta a ${f.email}`
    : f.isLocalPreview
      ? `Correo de soporte: ${UNFILLED_PREVIEW_ES}`
      : 'Contáctanos mediante las opciones de contacto publicadas en este sitio'
  const contactVerb = f.email
    ? `escribe a ${f.email}`
    : f.isLocalPreview
      ? `contacta al soporte (${UNFILLED_PREVIEW_ES})`
      : 'contáctanos mediante las opciones de contacto publicadas en este sitio'

  if (kind === 'privacy') {
    const collectParagraph = f.hasCommerce
      ? `${f.entity} («nosotros») recopila únicamente la información mínima indispensable para operar ${f.product}, como los datos de contacto de la cuenta, los identificadores de pedido gestionados por nuestros proveedores de pago y las entradas que envías para generar los resultados solicitados.`
      : `${f.entity} («nosotros») recopila únicamente la información mínima indispensable para operar ${f.product}, como las entradas que envías para generar los resultados solicitados y los registros técnicos esenciales de funcionamiento.`
    const useParagraph = f.hasCommerce
      ? `Utilizamos estos datos estrictamente para prestar y proteger ${f.product}, prevenir abusos y accesos no autorizados, atender consultas de soporte y cumplir obligaciones legales y contables.`
      : `Utilizamos estos datos estrictamente para prestar y proteger ${f.product}, prevenir abusos y accesos no autorizados, atender consultas de soporte y cumplir obligaciones legales aplicables.`
    const retentionParagraph = f.hasCommerce
      ? 'Los registros de cuenta y resultados generados se conservan solo durante el tiempo necesario para prestar el servicio o cumplir la ley. Trabajamos con proveedores confiables de infraestructura en la nube, correo electrónico y pagos.'
      : 'Las entradas enviadas y los registros técnicos se conservan solo durante el tiempo necesario para prestar el servicio o cumplir la ley. Trabajamos con proveedores confiables de infraestructura en la nube para mantener la estabilidad del servicio.'

    return {
      title: 'Política de privacidad',
      subtitle: `Cómo ${f.product} recopila, utiliza y protege tus datos personales.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Información que recopilamos',
          paragraphs: [
            collectParagraph,
            'La analítica opcional de producto permanece desactivada salvo activación explícita. No vendemos datos personales.',
          ],
        },
        { heading: '2. Cómo utilizamos la información', paragraphs: [useParagraph] },
        { heading: '3. Conservación de datos y proveedores', paragraphs: [retentionParagraph] },
        {
          heading: '4. Tus derechos y contacto',
          paragraphs: [
            `Según la normativa aplicable, puedes solicitar acceso, rectificación, exportación o eliminación de tus datos personales ${contactAction}.`,
          ],
        },
      ],
    }
  }

  if (kind === 'terms') {
    const useSection = f.hasCommerce
      ? {
          heading: '2. Cuentas y uso aceptable',
          paragraphs: [
            'Eres responsable de mantener seguras tus credenciales y de garantizar que el contenido que envíes cumpla la ley aplicable y los derechos de propiedad intelectual de terceros. Se prohíbe el abuso automatizado, la extracción masiva o cualquier intento de eludir controles de seguridad.',
          ],
        }
      : {
          heading: '2. Uso aceptable',
          paragraphs: [
            'Eres responsable de garantizar que el contenido que envíes cumpla la ley aplicable y los derechos de propiedad intelectual de terceros. Se prohíbe el abuso automatizado, la extracción masiva o cualquier intento de eludir controles de seguridad.',
          ],
        }
    const orderWording =
      f.productType === 'physical'
        ? 'Los productos físicos y pedidos relacionados se cobran según el precio mostrado al finalizar la compra. Pueden aplicarse impuestos y gastos de envío según tu dirección de entrega. Consulta nuestra Política de reembolsos para conocer las condiciones de devolución y reembolso.'
        : f.productType === 'digital'
          ? 'Los contenidos digitales, cursos y compras únicas se cobran según el precio mostrado al finalizar la compra. Pueden aplicarse impuestos según tu dirección de facturación. Consulta nuestra Política de reembolsos para conocer los criterios de reembolso.'
          : 'Los servicios de pago, reservas o compras únicas se cobran según el precio mostrado al finalizar la compra. Pueden aplicarse impuestos según tu dirección de facturación. Consulta nuestra Política de reembolsos para conocer las condiciones de cancelación y reembolso.'
    const thirdSection = f.hasCommerce
      ? { heading: '3. Pedidos y pagos', paragraphs: [orderWording] }
      : {
          heading: '3. Disponibilidad del servicio y actualizaciones',
          paragraphs: [
            `Nos esforzamos por mantener ${f.product} confiable y disponible, y podemos actualizar o mejorar funciones con el tiempo. Cuando haya cambios relevantes, publicaremos los términos actualizados en esta página.`,
          ],
        }
    const lawClause = f.jurisdiction ? `bajo las leyes de ${f.jurisdiction}` : 'según la ley aplicable'

    return {
      title: 'Términos del servicio',
      subtitle: `Condiciones que rigen tu acceso y uso de ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Aceptación de los términos',
          paragraphs: [
            `Al acceder o utilizar ${f.product}, operado por ${f.entity}, aceptas estos Términos del servicio y nuestra Política de privacidad.`,
          ],
        },
        useSection,
        thirdSection,
        {
          heading: '4. Exención de responsabilidad y ley aplicable',
          paragraphs: [
            `${f.product} se ofrece «tal cual» y «según disponibilidad» en la máxima medida permitida ${lawClause}. ${contactSentence} si tienes dudas sobre estos términos.`,
          ],
        },
      ],
    }
  }

  // Refund policy (es)
  const processing = f.refundProcessingWindow
    ? `Los reembolsos aprobados se devuelven al método de pago original en un plazo de ${f.refundProcessingWindow}.`
    : f.isLocalPreview
      ? `Plazo de tramitación de reembolsos: ${UNFILLED_PREVIEW_ES}.`
      : 'Los reembolsos aprobados se devuelven al método de pago original según los plazos habituales del procesador de pagos.'

  const howToRequest = (refPhrase: string) =>
    f.email
      ? `Envía un correo a ${f.email} indicando tu ${refPhrase} y la fecha de compra. ${processing}`
      : f.isLocalPreview
        ? `Correo de soporte: ${UNFILLED_PREVIEW_ES}. ${processing}`
        : `Envía tu ${refPhrase} y la fecha de compra mediante las opciones de contacto publicadas en este sitio. ${processing}`

  if (f.productType === 'credits') {
    const windowCredits = f.refundWindow
      ? `Las solicitudes enviadas dentro de los ${f.refundWindow} posteriores a la fecha de compra inicial pueden revisarse cuando la suscripción, el paquete de créditos o el producto único no se haya consumido de forma sustancial.`
      : f.isLocalPreview
        ? `Plazo de solicitud de reembolso: ${UNFILLED_PREVIEW_ES}.`
        : 'Las solicitudes enviadas poco después de la fecha de compra inicial pueden revisarse cuando la suscripción, el paquete de créditos o el producto único no se haya consumido de forma sustancial.'
    return {
      title: 'Política de reembolsos',
      subtitle: `Reglas claras para suscripciones, paquetes de créditos y compras únicas en ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Plazo de elegibilidad', paragraphs: [windowCredits] },
        {
          heading: '2. Fallos de tareas y errores de cobro',
          paragraphs: [
            `Si un fallo técnico confirmado impide entregar un resultado de pago y los créditos reservados no se liberan automáticamente, ${contactVerb} con tu número de pedido o tarea para restablecer los créditos o tramitar el reembolso.`,
          ],
        },
        {
          heading: '3. Cancelación de suscripción',
          paragraphs: [
            'Puedes cancelar las suscripciones recurrentes en cualquier momento desde la configuración de tu cuenta. El acceso continuará hasta el final del periodo ya pagado, salvo que la legislación local exija un reembolso proporcional.',
          ],
        },
        {
          heading: '4. Cómo solicitar un reembolso',
          paragraphs: [
            f.email
              ? `Envía un correo a ${f.email} desde la dirección asociada a tu cuenta con tu número de pedido y la fecha de compra. ${processing}`
              : f.isLocalPreview
                ? `Correo de soporte: ${UNFILLED_PREVIEW_ES}. ${processing}`
                : `Envía tu número de pedido y la fecha de compra mediante las opciones de contacto publicadas en este sitio. ${processing}`,
          ],
        },
      ],
    }
  }

  if (f.productType === 'digital') {
    const windowDigital = f.refundWindow
      ? `Las solicitudes enviadas dentro de los ${f.refundWindow} posteriores a la fecha de compra pueden revisarse cuando el contenido digital, curso o archivo descargable no haya sido descargado, desbloqueado ni consumido de forma sustancial.`
      : f.isLocalPreview
        ? `Plazo de solicitud de reembolso: ${UNFILLED_PREVIEW_ES}.`
        : 'Las solicitudes enviadas poco después de la fecha de compra pueden revisarse cuando el contenido digital, curso o archivo descargable no haya sido descargado, desbloqueado ni consumido de forma sustancial.'
    return {
      title: 'Política de reembolsos',
      subtitle: `Reglas claras de reembolso para contenidos digitales y compras únicas en ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Plazo de elegibilidad', paragraphs: [windowDigital] },
        {
          heading: '2. Problemas de entrega y cobros duplicados',
          paragraphs: [
            `Si un fallo técnico confirmado impide acceder o descargar tu producto digital comprado, o detectas un cobro duplicado, ${contactVerb} con tu número de pedido para resolverlo o tramitar un reembolso.`,
          ],
        },
        {
          heading: '3. Acceso a contenido digital y derechos legales',
          paragraphs: [
            'Dado que los archivos digitales y cursos en línea se entregan de inmediato, por lo general no se ofrecen reembolsos una vez descargado, desbloqueado por completo o consumido de forma sustancial el contenido, salvo lo exigido por la normativa de protección al consumidor.',
          ],
        },
        { heading: '4. Cómo solicitar un reembolso', paragraphs: [howToRequest('número de pedido')] },
      ],
    }
  }

  if (f.productType === 'physical') {
    const windowPhysical = f.refundWindow
      ? `Las solicitudes de devolución y reembolso enviadas dentro de los ${f.refundWindow} posteriores a la entrega pueden revisarse cuando el artículo físico se conserve sin abrir, sin usar y en su embalaje original con todos sus accesorios.`
      : f.isLocalPreview
        ? `Plazo de devolución y reembolso: ${UNFILLED_PREVIEW_ES}.`
        : 'Las solicitudes de devolución y reembolso enviadas poco después de la entrega pueden revisarse cuando el artículo físico se conserve sin abrir, sin usar y en su embalaje original con todos sus accesorios.'
    return {
      title: 'Política de reembolsos',
      subtitle: `Reglas claras de devolución y reembolso para productos físicos comprados en ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. Plazo de devolución y reembolso', paragraphs: [windowPhysical] },
        {
          heading: '2. Artículos dañados, incorrectos o cobros duplicados',
          paragraphs: [
            `Si tu artículo llega dañado, defectuoso o incorrecto, o notas un cobro duplicado, conserva el embalaje y fotos y ${contactVerb} con tu número de pedido para obtener un reemplazo o reembolso total.`,
          ],
        },
        {
          heading: '3. Envío de devolución e inspección',
          paragraphs: [
            'Los productos devueltos deben enviarse en su estado original. Los gastos de envío de devolución corren generalmente por cuenta del comprador cuando no hay defecto, y los cubrimos nosotros si el artículo llegó dañado, defectuoso o equivocado, conforme a las leyes locales de protección al consumidor.',
          ],
        },
        { heading: '4. Cómo solicitar un reembolso', paragraphs: [howToRequest('número de pedido')] },
      ],
    }
  }

  // 'booking' (explicit opt-in) & 'general'
  const windowNeutral = f.refundWindow
    ? `Las solicitudes enviadas dentro de los ${f.refundWindow} posteriores a la compra o reserva inicial pueden revisarse cuando el servicio o entregable solicitado aún no se haya completado por completo.`
    : f.isLocalPreview
      ? `Plazo de solicitud de reembolso: ${UNFILLED_PREVIEW_ES}.`
      : 'Las solicitudes enviadas poco después de la compra o reserva inicial pueden revisarse cuando el servicio o entregable solicitado aún no se haya completado por completo.'
  return {
    title: 'Política de reembolsos',
    subtitle: `Reglas claras de reembolso y cancelación para servicios y entregables en ${f.product}.`,
    templateNotice: '',
    effectiveLabel,
    sections: [
      { heading: '1. Plazo de elegibilidad', paragraphs: [windowNeutral] },
      {
        heading: '2. Incidencias del servicio y errores de cobro',
        paragraphs: [
          `Si un fallo técnico confirmado impide la prestación del servicio solicitado o detectas un cobro duplicado, ${contactVerb} con tu referencia para una pronta solución o reembolso.`,
        ],
      },
      {
        heading: '3. Cancelaciones y reprogramación',
        paragraphs: [
          `Si necesitas cancelar o reprogramar antes de la entrega o fecha reservada, ${contactVerb}. Se aplicarán los plazos de aviso publicados y las normas locales de protección al consumidor.`,
        ],
      },
      { heading: '4. Cómo solicitar un reembolso', paragraphs: [howToRequest('referencia de pedido o reserva')] },
    ],
  }
}
