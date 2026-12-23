import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/ui/dialog'
import { Input } from '../../components/ui/input'
import { Textarea } from '../../components/ui/textarea'
import { adminFetch as transport } from './api'

type Decision = 'record_only' | 'reclaim'
interface Case {
  provider: string
  environment: string
  paymentRef: string
  disputeRef: string
  adopted: number
  status: 'won' | 'lost' | 'open'
  accountId: string | null
  accountKind: string | null
  orderId: string | null
  merchant: string | null
  amount: number | null
  paidCurrency: string | null
  disputeAmount: number | null
  currency: string | null
  association: 'matched' | 'missing' | 'conflict'
  credits: { granted: number; used: number; held: number; available: number; adjusted: number; reclaimed: number; affected: number }
  evidence: Array<{ id: string; reason: string; delta: number; fromBatch: number }>
  adjustments: number
  note: string | null
  refunds: number
  resolved: number
  decision: 'recorded' | 'executed' | null
  closed: boolean
  actions: Decision[]
}
type Preview = Case & { previewToken: string; enabled: boolean }
type List = { enabled: boolean; items: Case[]; more: boolean }
type Text = (en: string, zh: string, de: string) => string

function keyOf(item: Case) {
  const { provider, environment, paymentRef, disputeRef } = item
  return { provider, environment, paymentRef, disputeRef }
}

// Incremental installs may keep a transport that only consumes the query.
const adminFetch: <T>(path: string, options: Parameters<typeof transport>[1] & { signal?: AbortSignal }) => Promise<T> = transport

async function readCurrent<T>(signal: AbortSignal, request: Promise<T>): Promise<T> {
  const response = await request
  // Even when the retained transport cannot abort fetch, never publish a late response.
  signal.throwIfAborted()
  return response
}

function money(amount: number | null, currency: string | null, lang: string) {
  if (amount === null || !currency) return '—'
  try {
    const format = new Intl.NumberFormat(lang, { style: 'currency', currency })
    return format.format(amount / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2))
  } catch { return '—' }
}

function label(item: Case, t: Text) {
  if (item.decision === 'recorded') return t('Already handled', '已登记人工处理', 'Bereits bearbeitet')
  if (item.decision === 'executed') return t('Decision applied', '已按预览处理', 'Entscheidung ausgeführt')
  if (item.association === 'missing') return t('Payment missing', '未找到付款', 'Zahlung fehlt')
  if (item.association === 'conflict') return t('Conflicting evidence', '归属或证据冲突', 'Widersprüchliche Angaben')
  if (item.closed) return t('Already settled', '已结清', 'Bereits abgerechnet')
  return item.adopted ? t('Linked by a new event', '新通知已关联', 'Durch neue Meldung zugeordnet')
    : t('Check this match', '请核对匹配结果', 'Zuordnung prüfen')
}

function amountLine(item: Case, t: Text) {
  const { available, used, affected } = item.credits
  return t(`${available} available · ${used} used · ${affected} affected`,
    `可用 ${available} · 已用 ${used} · 涉及 ${affected}`,
    `${available} verfügbar · ${used} genutzt · ${affected} betroffen`)
}

export function LegacyDisputes({ actor, lang }: { actor: string; lang: 'en' | 'zh' | 'de' }) {
  const [page, setPage] = useState(1)
  const [selected, select] = useState<Case | null>(null)
  const t: Text = (en, zh, de) => lang === 'zh' ? zh : lang === 'de' ? de : en
  const history = useQuery({
    queryKey: ['admin-legacy-disputes', actor, page],
    queryFn: ({ signal }) => readCurrent(signal, adminFetch<List>('/api/admin/reviews/disputes/legacy/list', { query: { page }, signal })),
    gcTime: 0, retry: false,
  })
  const rows = history.data
  const retry = t('Refresh the case list', '刷新历史清单', 'Liste aktualisieren')
  if (history.isError) return <Button size="sm" variant="outline" onClick={() => void history.refetch()}>{retry}</Button>
  if (!rows || (!rows.items.length && page === 1)) return null
  return (
    <section className="min-w-0 rounded-xl border bg-card text-sm" aria-label={t('Historical disputes', '历史争议', 'Frühere Fälle')}>
      <div className="space-y-1 border-b px-4 py-3">
        <h2 className="font-semibold">{t('Disputes unmatched at upgrade', '升级时未关联的争议', 'Beim Upgrade nicht zugeordnete Fälle')}</h2>
        <p className="text-muted-foreground">{t(
          'Opening this list changes no credits. Check other batches for manual deductions. New notices still apply until you confirm.',
          '查看清单不会扣分。人工调分可能扣在其他批次，请核对整笔付款。确认前，新通知仍会正常处理。',
          'Die Liste ändert kein Guthaben. Prüfen Sie manuelle Abzüge in anderen Paketen. Bis zur Bestätigung gelten neue Meldungen.',
        )}</p>
        {!rows.enabled && <p className="text-warning-ink">{t('Read only', '当前只读', 'Nur Lesen')}</p>}
      </div>
      {rows.items.map(item => (
        <div key={JSON.stringify(keyOf(item))} className="flex flex-wrap items-center gap-3 border-b px-4 py-3 last:border-0">
          <div className="min-w-0 flex-1 basis-52 space-y-1 break-words">
            <p className="font-medium">{item.provider} · {item.environment} · {money(item.amount, item.paidCurrency, lang)}</p>
            <p className="break-all font-mono text-xs text-muted-foreground">{item.paymentRef} / {item.disputeRef}</p>
          </div>
          <div className="min-w-0 flex-1 basis-64 space-y-1">
            <p>{label(item, t)}{item.adjustments > 0 && <span className="text-warning-ink"> · {t('Manual deductions', '有人工扣分记录', 'Manuelle Abzüge')}</span>}</p>
            <p className="text-xs text-muted-foreground tabular-nums">{amountLine(item, t)}</p>
          </div>
          <Button data-legacy-inspect variant="outline" size="sm" onClick={() => select(item)}>{t('Preview', '逐笔预览', 'Vorschau')}</Button>
        </div>
      ))}
      {(page > 1 || rows.more) && <div className="flex items-center justify-end gap-2 px-4 py-2">
        <Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>{t('Previous', '上一页', 'Zurück')}</Button>
        {page}
        <Button variant="outline" size="sm" disabled={!rows.more} onClick={() => setPage(page + 1)}>{t('Next', '下一页', 'Weiter')}</Button>
      </div>}
      {selected && <Review key={JSON.stringify([actor, keyOf(selected)])} item={selected} actor={actor} lang={lang} t={t} close={() => select(null)} />}
    </section>
  )
}

function Review({ item, actor, lang, t, close }: { item: Case; actor: string; lang: string; t: Text; close: () => void }) {
  const client = useQueryClient()
  const [choice, choose] = useState<Decision | null>(null)
  const [checked, check] = useState(false)
  const [reason, setReason] = useState('')
  const [evidenceRef, setEvidence] = useState('')
  const [requestId] = useState(() => crypto.randomUUID())
  const query = useQuery({
    queryKey: ['admin-legacy-preview', actor, keyOf(item), requestId],
    queryFn: ({ signal }) => readCurrent(signal, adminFetch<Preview>('/api/admin/reviews/disputes/legacy/preview', { query: keyOf(item), signal })),
    retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const p = query.data
  const error = t('Close and refresh the case before trying again.', '请关闭并刷新清单，重新核对。', 'Schließen und erneut prüfen.')
  const mutation = useMutation({
    mutationFn: () => adminFetch('/api/admin/reviews/disputes/legacy/confirm', {
      method: 'POST', body: { ...keyOf(item), previewToken: p?.previewToken, decision: choice, requestId, evidenceRef, reason, confirm: checked },
    }),
    onSuccess: () => {
      toast.success(t('Decision saved', '已记录本案决定', 'Entscheidung gespeichert'))
      void client.invalidateQueries({ queryKey: ['admin-reviews-disputes'] })
      void client.invalidateQueries({ queryKey: ['admin-reviews'] })
      close()
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ['admin-legacy-disputes'] }),
    retry: false,
  })
  const ready = checked && choice && reason.trim().length >= 3 && evidenceRef.trim().length >= 3 &&
    !mutation.isPending && !mutation.isError
  const submit = choice === 'reclaim'
    ? t(`Reclaim ${p?.credits.affected} credits`, `确认回收 ${p?.credits.affected} 积分`, `${p?.credits.affected} Punkte einziehen`)
    : t('Confirm decision', '确认本案决定', 'Entscheidung bestätigen')
  return (
    <Dialog open onOpenChange={open => { if (!open && !mutation.isPending) close() }}>
      <DialogContent className="w-[min(38rem,calc(100%-2rem))] grid-cols-[minmax(0,1fr)] max-sm:p-4" closeLabel={t('Close', '关闭', 'Schließen')}>
        <DialogHeader>
          <DialogTitle>{t('Review one dispute', '核对单笔争议', 'Einzelfall prüfen')}</DialogTitle>
          <DialogDescription className="break-all">{item.provider} · {item.environment} · {item.paymentRef} / {item.disputeRef}</DialogDescription>
        </DialogHeader>
        {query.isPending && <p role="status">{t('Loading…', '加载中…', 'Wird geladen…')}</p>}
        {p && <div data-legacy-preview className="min-w-0 space-y-3 text-sm [overflow-wrap:anywhere]">
          <div className="rounded-lg bg-muted/60 p-3 text-xs leading-5">
            <p className="font-semibold">{label(p, t)} · {p.status === 'won' ? t('Won', '胜诉', 'Gewonnen')
              : p.status === 'open' ? t('Open', '处理中', 'Offen') : t('Lost', '败诉', 'Verloren')}</p>
            <p>{t('Paid / disputed', '实收 / 争议', 'Bezahlt / strittig')}　{money(p.amount, p.paidCurrency, lang)} / {money(p.disputeAmount, p.currency, lang)}</p>
            <p>{t('Merchant', '商户', 'Händler')}　{p.merchant ?? t('Verify in your records', '请核对原商户记录', 'In Ihren Unterlagen prüfen')}</p>
            <p>{t('Order', '订单', 'Bestellung')}　{p.orderId ?? '—'}</p>
            <p>{p.accountKind === 'team' ? t('Team', '团队', 'Team') : t('Account', '账户', 'Konto')}　{p.accountId ?? '—'}</p>
            <p className="mt-1 font-medium">{amountLine(p, t)}</p>
            <p>{t('Issued / held / recovered on payment', '本笔发放 / 占用 / 回收', 'Gutgeschrieben / reserviert / eingezogen')}　{p.credits.granted} / {p.credits.held} / {p.credits.reclaimed}</p>
          </div>
          {!!(p.note || p.resolved || p.refunds) && <p>{t('Review existing notes, decisions and refunds.', '请核对已有备注、裁决及退款。', 'Notizen, Entscheidungen und Erstattungen prüfen.')} {p.note}</p>}
          {p.adjustments > 0 && <div className="text-xs">
            <strong>{t('Recent manual deductions', '近期人工扣分', 'Letzte manuelle Abzüge')} ({p.adjustments})</strong>
            {p.evidence.map(a => <p key={a.id}>{a.delta} · {a.reason} · {t('From this batch', '本批扣除', 'Aus diesem Paket')} {a.fromBatch} · {a.id}</p>)}
          </div>}
          {!p.enabled ? <p>{t('Read only', '当前只读', 'Nur Lesen')}</p> : p.actions.length === 0 ?
            <p>{t('No action available for this case.', '本案不可操作。', 'Keine Aktion für diesen Fall verfügbar.')}</p> :
            <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (ready) mutation.mutate() }}>
              <fieldset disabled={mutation.isPending || mutation.isError} className="space-y-2">
                <legend className="font-medium">{t('Choose one action', '请选择一种操作', 'Aktion auswählen')}</legend>
                {p.actions.map(action => (
                  <label key={action} className="flex cursor-pointer items-start gap-2 rounded-lg border p-2.5">
                    <input className="mt-1" type="radio" name="decision" value={action} checked={choice === action}
                      onChange={() => { choose(action); check(false) }} />
                    {action === 'record_only'
                      ? t('Already handled. Record only and leave credits unchanged.', '已人工处理。仅登记，积分不变。', 'Schon bearbeitet. Nur dokumentieren, Guthaben unverändert lassen.')
                      : <span className="font-medium text-destructive">{t(
                          `Not yet handled. Reclaim ${p.credits.affected} credits and release holds. This cannot be undone.`,
                          `尚未处理。回收 ${p.credits.affected} 积分并释放预占，此操作不可撤销。`,
                          `Noch offen. ${p.credits.affected} Punkte endgültig einziehen und Reservierungen aufheben.`,
                        )}</span>}
                  </label>
                ))}
              </fieldset>
              <label htmlFor="historical-evidence" className="block space-y-1">{t('Evidence reference', '核对凭据编号', 'Belegnummer')}
                <Input id="historical-evidence" required minLength={3} maxLength={160} value={evidenceRef} onChange={e => setEvidence(e.target.value)} /></label>
              <label htmlFor="historical-reason" className="block space-y-1">{t('Reason', '处理依据', 'Begründung')}
                <Textarea id="historical-reason" required minLength={3} maxLength={200} className="min-h-14" value={reason} onChange={e => setReason(e.target.value)} /></label>
              <label className="flex items-start gap-2 text-xs leading-5">
                <input type="checkbox" className="mt-1" checked={checked} onChange={e => check(e.target.checked)} disabled={!choice} />
                {t('I verified the merchant, payment, account and prior deductions across batches. Later notices for this case will only update its status.',
                  '我已核对原商户、付款、账户和其他批次的人工扣分。确认后，本案的新通知只更新状态。',
                  'Ich habe Händler, Zahlung, Konto und frühere Abzüge in anderen Paketen geprüft. Neue Meldungen ändern nur den Fallstatus.')}
              </label>
              <Button type="submit" className="w-full" disabled={!ready} variant={choice === 'reclaim' ? 'destructive' : 'default'}>{submit}</Button>
            </form>}
        </div>}
        {(mutation.isError || query.isError) && <p className="text-sm text-destructive" role="alert">{error}</p>}
      </DialogContent>
    </Dialog>
  )
}
