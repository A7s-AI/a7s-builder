import { translations, type Locale } from '../i18n'
import { words } from './words'

function live(locale: Locale, current: string, services: string, generate: string, credits: string,
  reserved: string, settled: string, available: string, music: string, runError: string, login: string, closed: string,
  configured: string, off: string, account: string, cancel: string, unknown: string, empty: string,
  states: { reserving: string; queued: string; processing: string; needs_review: string; settling: string; releasing: string;
    succeeded: string; failed: string; canceled: string }) {
  const { brief, agentDocs, copyGuide, copied } = translations[locale]
  return { ...words[locale], heading: words[locale].live, current, services, generate, credits, reserved, settled,
    available, music, runError, login, closed, configured, off, account, guide: agentDocs, copy: copyGuide,
    copied, cancel, unknown, empty, states, brief }
}

export const labels = {
  en: live('en', 'Recent tasks', 'Services', 'Confirm and generate', 'credits', 'Reserved', 'Used', 'Available',
    'Add background music', 'The request could not complete.', 'Sign in to your product account to continue.',
    'Live generation is unavailable for this feature. Check the configured services and credit cost.',
    'Configured', 'Unavailable', 'Account settings', 'Cancel',
    'Submission status is unknown. Check the task list before submitting again.', 'No tasks yet.',
    { reserving: 'Reserving credits', queued: 'Queued', processing: 'Generating', needs_review: 'Waiting for reconciliation',
      settling: 'Settling credits', releasing: 'Releasing credits', succeeded: 'Ready', failed: 'Failed', canceled: 'Canceled' }),
  zh: live('zh', '最近任务', '服务配置', '确认积分并生成', '积分', '已冻结', '已使用', '可用',
    '添加背景音乐', '请求未完成。', '登录账户后即可继续。', '此功能的真实生成暂不可用。请检查服务配置和积分价格。',
    '已配置', '不可用', '账户设置', '取消', '提交状态未知。请先查看任务列表，再决定是否提交。', '暂无任务。',
    { reserving: '冻结积分中', queued: '排队中', processing: '生成中', needs_review: '等待查单',
      settling: '结算积分中', releasing: '解冻积分中', succeeded: '可下载', failed: '失败', canceled: '已取消' }),
  ja: live('ja', '最近のタスク', 'サービス', '確認して生成', 'クレジット', '保留中', '使用済み', '利用可能',
    'BGM を追加', 'リクエストを完了できませんでした。', 'ログインして続行してください。', 'この機能は現在利用できません。サービスと料金の設定を確認してください。',
    '設定済み', '利用不可', 'アカウント設定', 'キャンセル', '送信状況が不明です。再送信の前にタスク一覧をご確認ください。', 'タスクはありません。',
    { reserving: 'クレジット確保中', queued: '待機中', processing: '生成中', needs_review: '確認待ち',
      settling: '精算中', releasing: '返却中', succeeded: '完了', failed: '失敗', canceled: 'キャンセル済み' }),
  ko: live('ko', '최근 작업', '서비스', '확인 후 생성', '크레딧', '예약됨', '사용됨', '사용 가능',
    '배경 음악 추가', '요청을 완료하지 못했습니다.', '계속하려면 로그인하세요.', '이 기능을 사용할 수 없습니다. 서비스와 가격 설정을 확인하세요.',
    '설정됨', '사용 불가', '계정 설정', '취소', '제출 상태가 불분명합니다. 다시 제출하기 전에 작업 목록을 확인하세요.', '아직 작업이 없습니다.',
    { reserving: '크레딧 예약 중', queued: '대기 중', processing: '생성 중', needs_review: '확인 대기 중',
      settling: '정산 중', releasing: '반환 중', succeeded: '완료', failed: '실패', canceled: '취소됨' }),
  de: live('de', 'Letzte Aufgaben', 'Dienste', 'Bestätigen und erstellen', 'Credits', 'Reserviert', 'Verwendet', 'Verfügbar',
    'Hintergrundmusik hinzufügen', 'Anfrage fehlgeschlagen.', 'Bitte melde dich an.', 'Nicht verfügbar. Prüfe die Dienste und die Kosten.',
    'Konfiguriert', 'Nicht verfügbar', 'Konto', 'Abbrechen', 'Übertragung unklar. Prüfe vor einem neuen Versuch die Aufgabenliste.', 'Noch keine Aufgaben.',
    { reserving: 'Credits werden reserviert', queued: 'In Warteschlange', processing: 'In Arbeit', needs_review: 'Wartet auf Prüfung',
      settling: 'Abrechnung', releasing: 'Freigabe', succeeded: 'Fertig', failed: 'Fehlgeschlagen', canceled: 'Abgebrochen' }),
  fr: live('fr', 'Tâches récentes', 'Services', 'Confirmer et créer', 'crédits', 'Réservés', 'Utilisés', 'Disponibles',
    'Ajouter une musique de fond', 'Échec de la demande.', 'Connectez-vous pour continuer.', 'Fonction indisponible. Vérifiez les services et le tarif.',
    'Configuré', 'Indisponible', 'Compte', 'Annuler', 'Envoi incertain. Vérifiez la liste des tâches avant de réessayer.', 'Aucune tâche.',
    { reserving: 'Réservation', queued: 'En attente', processing: 'Création', needs_review: 'À vérifier',
      settling: 'Débit en cours', releasing: 'Libération des crédits', succeeded: 'Prêt', failed: 'Échec', canceled: 'Annulé' }),
  es: live('es', 'Tareas recientes', 'Servicios', 'Confirmar y crear', 'créditos', 'Reservados', 'Usados', 'Disponibles',
    'Añadir música de fondo', 'Error en la solicitud.', 'Inicia sesión para continuar.', 'Función no disponible. Revisa los servicios y los precios.',
    'Configurado', 'No disponible', 'Cuenta', 'Cancelar', 'Estado desconocido. Consulta las tareas antes de volver a enviar.', 'Todavía no hay tareas.',
    { reserving: 'Reservando', queued: 'En cola', processing: 'Creando', needs_review: 'Pendiente de revisión',
      settling: 'Cobrando', releasing: 'Liberando créditos', succeeded: 'Listo', failed: 'Error', canceled: 'Cancelado' }),
  pt: live('pt', 'Tarefas recentes', 'Serviços', 'Confirmar e gerar', 'créditos', 'Reservados', 'Usados', 'Disponíveis',
    'Adicionar música de fundo', 'Falha na solicitação.', 'Entre para continuar.', 'Recurso indisponível. Confira os serviços e o preço.',
    'Configurado', 'Indisponível', 'Conta', 'Cancelar', 'Envio incerto. Confira as tarefas antes de enviar novamente.', 'Ainda não há tarefas.',
    { reserving: 'Reservando', queued: 'Na fila', processing: 'Gerando', needs_review: 'Aguardando revisão',
      settling: 'Cobrando', releasing: 'Liberando créditos', succeeded: 'Pronto', failed: 'Falha', canceled: 'Cancelado' }),
} satisfies Record<Locale, ReturnType<typeof live>>

function recovery(original: string, edit: string, refill: string, returned: string, held: string,
  spent: string, check: string, declined: string, incomplete: string, unavailable: string,
  busy: string, checking: string, review: string, unknown: string) {
  return { original, edit, refill, returned, held, spent, check, declined, incomplete, unavailable,
    busy, checking, review, unknown }
}

export const recoveryWords = {
  en: recovery('Retry original', 'Edit and retry', 'Enter a new description', 'Credits returned.', 'Credits on hold.',
    'Credits already charged.', 'Check your balance.', 'The service declined this request. Try rewording it.',
    'The result was incomplete. Try a different description.', 'The service could not finish this task.',
    'The service is busy. We’re retrying automatically.', 'We’re checking the result with the provider.',
    'The site owner needs to check this task.', 'Something went wrong. Task'),
  zh: recovery('用原描述重试', '修改后再试', '重新填写', '积分已退回。', '积分暂时冻结。',
    '积分已扣除。', '请核对积分余额。', '生成服务未接受这次请求，可以换个说法再试。',
    '结果不完整，建议修改描述后再试。', '生成服务未能完成这次任务。',
    '生成服务繁忙，正在自动重试。', '正在向生成服务核实结果。', '这项任务需要站主核查。', '生成出错，任务编号'),
  ja: recovery('元の説明で再試行', '編集して再試行', '説明を再入力', 'クレジットを返却しました。', 'クレジットは保留中です。',
    'クレジットは使用済みです。', '残高をご確認ください。', 'リクエストが拒否されました。表現を変えてください。',
    '結果が不完全です。説明を変更してください。', 'サービスが処理を完了できませんでした。',
    '混雑のため自動で再試行しています。', 'サービスに結果を確認中です。', '管理者の確認が必要です。', 'エラーが発生しました。タスク'),
  ko: recovery('원문으로 재시도', '수정 후 재시도', '설명 다시 입력', '크레딧이 반환되었습니다.', '크레딧이 보류 중입니다.',
    '이미 크레딧이 차감되었습니다.', '잔액을 확인하세요.', '요청이 거절되었습니다. 표현을 바꿔 보세요.',
    '결과가 불완전합니다. 설명을 수정해 보세요.', '서비스가 작업을 완료하지 못했습니다.',
    '서비스가 혼잡하여 자동으로 재시도 중입니다.', '서비스에 결과를 확인하고 있습니다.', '관리자 확인이 필요합니다.', '오류가 발생했습니다. 작업'),
  de: recovery('Unverändert wiederholen', 'Bearbeiten und erneut versuchen', 'Beschreibung neu eingeben',
    'Credits zurückgegeben.', 'Credits reserviert.', 'Credits bereits abgebucht.', 'Bitte prüfe dein Guthaben.',
    'Der Dienst hat die Anfrage abgelehnt. Versuche eine andere Formulierung.',
    'Das Ergebnis war unvollständig. Ändere die Beschreibung.', 'Der Dienst konnte die Aufgabe nicht abschließen.',
    'Der Dienst ist ausgelastet. Wir versuchen es automatisch erneut.', 'Wir prüfen das Ergebnis beim Anbieter.',
    'Der Betreiber muss diese Aufgabe prüfen.', 'Ein Fehler ist aufgetreten. Aufgabe'),
  fr: recovery('Réessayer à l’identique', 'Modifier et réessayer', 'Saisir une description', 'Crédits restitués.',
    'Crédits réservés.', 'Crédits déjà débités.', 'Vérifiez votre solde.', 'Le service a refusé la demande. Reformulez-la.',
    'Résultat incomplet. Modifiez la description.', 'Le service n’a pas pu terminer la tâche.',
    'Service occupé. Nouvel essai automatique en cours.', 'Nous vérifions le résultat auprès du prestataire.',
    'Le responsable du site doit vérifier cette tâche.', 'Une erreur est survenue. Tâche'),
  es: recovery('Reintentar sin cambios', 'Editar y reintentar', 'Escribir otra descripción', 'Créditos devueltos.',
    'Créditos retenidos.', 'Créditos ya cobrados.', 'Comprueba tu saldo.', 'El servicio rechazó la solicitud. Prueba a reformularla.',
    'Resultado incompleto. Modifica la descripción.', 'El servicio no pudo completar la tarea.',
    'Servicio ocupado. Se reintentará automáticamente.', 'Estamos verificando el resultado con el proveedor.',
    'El responsable del sitio debe revisar la tarea.', 'Se produjo un error. Tarea'),
  pt: recovery('Repetir sem alterações', 'Editar e tentar de novo', 'Inserir nova descrição', 'Créditos devolvidos.',
    'Créditos reservados.', 'Créditos já cobrados.', 'Verifica o saldo.', 'O serviço recusou o pedido. Tenta reformulá-lo.',
    'Resultado incompleto. Altera a descrição.', 'O serviço não conseguiu concluir a tarefa.',
    'Serviço ocupado. Vamos tentar de novo automaticamente.', 'Estamos a verificar o resultado com o fornecedor.',
    'O responsável do site deve verificar a tarefa.', 'Ocorreu um erro. Tarefa'),
} satisfies Record<Locale, ReturnType<typeof recovery>>

export const reviewWords = {
  en: {
    held: 'We’re checking the result with the provider. Credits on hold. If you’d rather not wait, cancel for an immediate return of your credits.',
    confirm: 'Cancel this task and return the held credits? The provider may still finish processing it.',
  },
  zh: {
    held: '正在和生成服务核对结果，积分暂时冻结。不想等可以取消，积分会立即退回。',
    confirm: '确认取消本次任务并退回冻结积分？生成服务仍可能继续处理。',
  },
  ja: {
    held: '生成サービスに結果を確認中です。クレジットは一時保留中です。待たずにキャンセルすると、すぐに返却されます。',
    confirm: 'タスクをキャンセルし、保留中のクレジットを返却しますか？生成サービスでの処理は続く場合があります。',
  },
  ko: {
    held: '생성 서비스에 결과를 확인하고 있습니다. 크레딧은 일시 보류 중입니다. 기다리지 않고 취소하면 즉시 반환됩니다.',
    confirm: '작업을 취소하고 보류된 크레딧을 돌려받으시겠어요? 생성 서비스는 처리를 계속할 수 있습니다.',
  },
  de: {
    held: 'Wir prüfen das Ergebnis beim Anbieter. Deine Credits sind reserviert. Wenn du nicht warten möchtest, kannst du abbrechen und erhältst die Credits sofort zurück.',
    confirm: 'Aufgabe abbrechen und reservierte Credits zurückerhalten? Der Anbieter kann die Bearbeitung fortsetzen.',
  },
  fr: {
    held: 'Nous vérifions le résultat auprès du prestataire. Vos crédits sont réservés. Si vous ne souhaitez pas attendre, annulez pour les récupérer immédiatement.',
    confirm: 'Annuler la tâche et récupérer les crédits réservés ? Le prestataire peut poursuivre le traitement.',
  },
  es: {
    held: 'Estamos comprobando el resultado con el proveedor. Tus créditos están retenidos temporalmente. Si no quieres esperar, cancela para recuperarlos de inmediato.',
    confirm: '¿Cancelar la tarea y recuperar los créditos retenidos? El proveedor podría seguir procesándola.',
  },
  pt: {
    held: 'Estamos a verificar o resultado com o fornecedor. Os teus créditos estão reservados. Se não quiseres esperar, cancela para os recuperares de imediato.',
    confirm: 'Cancelar a tarefa e recuperar os créditos reservados? O fornecedor pode continuar o processamento.',
  },
} satisfies Record<Locale, { held: string; confirm: string }>

export const teamReviewWords = {
  en: {
    task: 'Team task',
    changed: 'The task details have changed. Review them before trying again.',
    amount: units => `This task has ${units} ${units === 1 ? 'credit' : 'credits'} on hold.`,
    held: 'The result is unconfirmed. As team owner, you can cancel to return the held credits to the team.',
    confirm: 'Cancel this task and return the credits to the team? The provider may still finish processing it.',
  },
  zh: {
    task: '团队任务编号',
    changed: '任务信息已更新，请核对后再试。',
    amount: units => `本项已冻结 ${units} 积分。`,
    held: '生成结果尚未确认。你是团队所有者，可以取消这项任务，将冻结的积分退回团队。',
    confirm: '确认取消这项任务并把冻结的积分退回团队？生成服务仍可能继续处理。',
  },
  ja: {
    task: 'チームのタスク',
    changed: 'タスク情報が更新されました。内容を確認してからもう一度お試しください。',
    amount: units => `このタスクで ${units} クレジットを保留中です。`,
    held: '結果は未確認です。チームオーナーはタスクをキャンセルして、保留中のクレジットをチームに戻せます。',
    confirm: 'タスクをキャンセルしてチームにクレジットを戻しますか？生成サービスでの処理は続く場合があります。',
  },
  ko: {
    task: '팀 작업',
    changed: '작업 정보가 변경되었습니다. 내용을 확인한 후 다시 시도하세요.',
    amount: units => `이 작업에 ${units}크레딧이 보류되어 있습니다.`,
    held: '결과가 아직 확인되지 않았습니다. 팀 소유자는 작업을 취소하고 보류된 크레딧을 팀에 돌려줄 수 있습니다.',
    confirm: '작업을 취소하고 크레딧을 팀에 반환할까요? 생성 서비스는 처리를 계속할 수 있습니다.',
  },
  de: {
    task: 'Teamaufgabe',
    changed: 'Die Aufgabendetails haben sich geändert. Prüfe sie, bevor du es erneut versuchst.',
    amount: units => `Für diese Aufgabe ${units === 1 ? 'ist 1 Credit' : `sind ${units} Credits`} reserviert.`,
    held: 'Das Ergebnis steht noch aus. Als Teaminhaber kannst du die Aufgabe abbrechen und die reservierten Credits ans Team zurückgeben.',
    confirm: 'Aufgabe abbrechen und Credits ans Team zurückgeben? Der Anbieter kann die Bearbeitung fortsetzen.',
  },
  fr: {
    task: 'Tâche de l’équipe',
    changed: 'Les informations de la tâche ont changé. Vérifiez-les avant de réessayer.',
    amount: units => `${units} ${units === 1 ? 'crédit est réservé' : 'crédits sont réservés'} pour cette tâche.`,
    held: 'Le résultat reste à confirmer. En tant que propriétaire de l’équipe, vous pouvez annuler la tâche pour lui restituer les crédits réservés.',
    confirm: 'Annuler cette tâche et restituer les crédits à l’équipe ? Le prestataire peut poursuivre le traitement.',
  },
  es: {
    task: 'Tarea del equipo',
    changed: 'Los datos de la tarea han cambiado. Revísalos antes de volver a intentarlo.',
    amount: units => `Esta tarea tiene ${units} ${units === 1 ? 'crédito retenido' : 'créditos retenidos'}.`,
    held: 'El resultado aún no está confirmado. Como propietario del equipo puedes cancelar la tarea y devolver los créditos retenidos al equipo.',
    confirm: '¿Cancelar esta tarea y devolver los créditos al equipo? El proveedor podría seguir procesándola.',
  },
  pt: {
    task: 'Tarefa da equipa',
    changed: 'Os dados da tarefa foram atualizados. Confere-os antes de tentares novamente.',
    amount: units => `Esta tarefa tem ${units} ${units === 1 ? 'crédito reservado' : 'créditos reservados'}.`,
    held: 'O resultado ainda não foi confirmado. Como proprietário da equipa, podes cancelar a tarefa para devolver os créditos reservados à equipa.',
    confirm: 'Cancelar a tarefa e devolver os créditos à equipa? O fornecedor pode continuar o processamento.',
  },
} satisfies Record<Locale, { task: string; changed: string; amount: (units: number) => string; held: string; confirm: string }>
