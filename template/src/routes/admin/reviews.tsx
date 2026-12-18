import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { ArrowUpRight, CheckCircle2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { adminFetch, formatMoney, hasAdminCapability } from '../../admin/ui/api'
import { useAdminSession } from '../../admin/ui/context'
import { formatEpochPrecise } from '../../admin/ui/format'
import { useAdminLocale } from '../../admin/ui/i18n'
import { DataTable, type DataTableColumn } from '../../components/patterns/DataTable'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog'
import { NativeSelect } from '../../components/ui/native-select'
import { Textarea } from '../../components/ui/textarea'

export const Route = createFileRoute('/admin/reviews')({
  component: AdminReviewsPage,
})

interface PeriodConflictCandidate {
  readonly role: 'first' | 'second' | 'newer'
  readonly starts: number
  readonly expires: number
  readonly observedAt: number
  readonly eventRef: string | null
}

interface ReviewItem {
  readonly reviewKind: 'refund' | 'exception'
  readonly provider: string
  readonly ref: string
  readonly orderId: string | null
  readonly status: string
  readonly reason: string | null
  readonly spent: number
  readonly reclaimed: number | null
  readonly amount: number | null
  readonly currency: string | null
  readonly created: number
  readonly resolvedAt: number | null
  readonly resolutionNote: string | null
  readonly periodConflict?: {
    readonly orderId: string
    readonly subscriptionRef: string
    readonly cycleRef: string
    readonly conflictEventRef: string
    readonly candidates: PeriodConflictCandidate[]
    readonly newerCandidate?: {
      readonly starts: number
      readonly expires: number
      readonly observedAt: number
      readonly eventRef: string | null
    } | null
    readonly queuedEventsCount: number
  }
}

function reasonLabel(reason: string | null, status: string, zh: boolean): string {
  const map: Record<string, { zh: string; en: string }> = {
    spent_before_refund: { zh: '退款前已消费部分积分', en: 'Credits spent before refund' },
    partial_reclaim_shortfall: { zh: '积分回收缺口', en: 'Credit reclaim shortfall' },
    pending_renewal_confirmation: { zh: '等待续费扣款确认（系统托管）', en: 'Pending renewal confirmation (auto-managed)' },
    amount_mismatch: { zh: '金额与订单目录不一致', en: 'Amount mismatch' },
    currency_mismatch: { zh: '币种不一致', en: 'Currency mismatch' },
    webhook_amount_mismatch: { zh: 'Webhook 金额不一致', en: 'Webhook amount mismatch' },
    duplicate_cycle: { zh: '重复扣费周期', en: 'Duplicate billing cycle' },
    period_cas_conflict: { zh: '订阅周期 CAS 并发冲突', en: 'Subscription period CAS conflict' },
    refund_pending_timeout: { zh: '退款结算超时', en: 'Refund settlement timeout' },
  }
  if (reason && map[reason]) return zh ? map[reason].zh : map[reason].en
  return reason || status
}

function candidateRoleLabel(role: PeriodConflictCandidate['role'], zh: boolean): string {
  if (role === 'first') return zh ? '候选 A（首个到达周期）' : 'Candidate A (first)'
  if (role === 'second') return zh ? '候选 B（后发到达周期）' : 'Candidate B (second)'
  return zh ? '候选 C（最新观测事件）' : 'Candidate: Newer (latest observed)'
}

function AdminReviewsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { session, refreshSession } = useAdminSession()
  const { locale } = useAdminLocale()
  const zh = locale === 'zh'
  const canResolve = hasAdminCapability(session, 'admin.reviews.resolve')

  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState<'unresolved' | 'resolved' | 'all'>('unresolved')
  const [selected, setSelected] = useState<ReviewItem | null>(null)
  const [note, setNote] = useState('')
  // Never pre-select a destructive candidate window — operator must explicitly choose.
  const [pickedCandidate, setPickedCandidate] = useState<PeriodConflictCandidate | null>(null)

  const reviewsQuery = useQuery({
    queryKey: ['admin-reviews', page, statusFilter],
    placeholderData: keepPreviousData,
    queryFn: () =>
      adminFetch<{ items: ReviewItem[]; total: number }>('/api/admin/reviews', {
        query: { page, pageSize: 25, status: statusFilter },
      }),
  })

  const resolveMutation = useMutation({
    mutationFn: () =>
      adminFetch('/api/admin/reviews/resolve', {
        method: 'POST',
        body: {
          kind: selected!.reviewKind,
          provider: selected!.provider,
          ref: selected!.ref,
          note: note.trim(),
          ...(selected!.periodConflict && pickedCandidate
            ? {
                selectedStarts: pickedCandidate.starts,
                selectedExpires: pickedCandidate.expires,
                expectedConflictEventRef: selected!.periodConflict.conflictEventRef,
              }
            : {}),
        },
      }),
    onSuccess: async () => {
      toast.success(zh ? '账务复核已裁决并写入审计日志' : 'Billing review resolved')
      setSelected(null)
      setNote('')
      setPickedCandidate(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-reviews'] }),
        refreshSession(),
      ])
    },
    onError: err => toast.error(err.message),
  })

  const columns: readonly DataTableColumn<ReviewItem>[] = [
    {
      id: 'kind',
      header: zh ? '类型 / 凭证' : 'Type',
      cell: row => {
        const linkedOrderId = row.orderId || row.periodConflict?.orderId || null
        return (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={row.reviewKind === 'exception' ? 'destructive' : 'warning'}>
                {row.reviewKind === 'refund' ? (zh ? '退款异常' : 'Refund') : (zh ? 'Webhook 异常' : 'Exception')}
              </Badge>
              <Badge variant="outline">{row.provider}</Badge>
            </div>
            <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
              <span className="truncate" title={row.ref}>{row.ref}</span>
              {linkedOrderId ? (
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation()
                    void navigate({ to: '/admin/orders', search: { order: linkedOrderId } })
                  }}
                  className="inline-flex shrink-0 items-center gap-0.5 text-primary-ink hover:underline"
                >
                  {zh ? '查看订单' : 'Order'}
                  <ArrowUpRight className="size-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        )
      },
    },
    {
      id: 'reason',
      header: zh ? '原因与消耗' : 'Reason / Usage',
      cell: row => (
        <div className="space-y-0.5 text-xs">
          <div className="font-medium text-foreground">{reasonLabel(row.reason, row.status, zh)}</div>
          {row.reason ? (
            <div className="font-mono text-[10px] text-muted-foreground">{row.reason}</div>
          ) : null}
          {row.spent > 0 ? (
            <div className="text-warning-ink">
              {zh ? `退款前已消耗：${row.spent} 积分` : `Spent before refund: ${row.spent} credits`}
            </div>
          ) : null}
          {row.periodConflict ? (
            <div className="text-destructive-ink">
              {zh
                ? `CAS 同毫秒周期冲突（${row.periodConflict.queuedEventsCount} 条事件排队等待裁决）`
                : `CAS same-ms period conflict (${row.periodConflict.queuedEventsCount} queued)`}
            </div>
          ) : null}
          {row.resolutionNote ? (
            <div className="mt-0.5 text-muted-foreground">
              {zh ? '裁决备注：' : 'Note: '}
              {row.resolutionNote}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      id: 'amount',
      header: zh ? '金额' : 'Amount',
      className: 'text-right tabular-nums text-xs',
      headerClassName: 'text-right',
      cell: row => (row.amount !== null ? formatMoney(row.amount, row.currency ?? 'USD', locale) : '—'),
    },
    {
      id: 'created',
      header: zh ? '观测时间（毫秒精度）' : 'Observed (ms precision)',
      className: 'text-[11px] text-muted-foreground tabular-nums',
      cell: row => (
        <span title={new Date(row.created * 1000).toISOString()}>{formatEpochPrecise(row.created, locale)}</span>
      ),
    },
    {
      id: 'actions',
      header: '',
      className: 'text-right',
      cell: row =>
        row.resolvedAt ? (
          <div className="inline-flex flex-col items-end gap-0.5">
            <Badge variant="success" className="inline-flex items-center gap-1">
              <CheckCircle2 className="size-3" aria-hidden="true" />
              {zh ? '已解决' : 'Resolved'}
            </Badge>
            {row.resolvedAt ? (
              <span className="text-[10px] text-muted-foreground tabular-nums">{formatEpochPrecise(row.resolvedAt, locale)}</span>
            ) : null}
          </div>
        ) : canResolve && row.reason !== 'pending_renewal_confirmation' ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            onClick={() => {
              setSelected(row)
              setNote('')
              // Intentionally no preselection — force explicit human choice.
              setPickedCandidate(null)
            }}
          >
            {zh ? '裁决处理' : 'Resolve'}
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">{zh ? '系统托管' : 'Auto-managed'}</span>
        ),
    },
  ]

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
          {zh ? '异常复核与 CAS 冲突' : 'Billing Reviews & CAS Conflicts'}
        </h1>
        <p className="text-sm text-muted-foreground">
          {zh
            ? '裁决退款积分缺口、Webhook 状态异常及同毫秒订阅周期 CAS 冲突；时间精确到毫秒并标注本地时区。'
            : 'Adjudicate refund credit shortfalls, webhook mismatches, and same-millisecond subscription period conflicts.'}
        </p>
      </div>

      <DataTable
        columns={columns}
        rows={reviewsQuery.data?.items ?? []}
        getRowId={r => `${r.reviewKind}:${r.provider}:${r.ref}`}
        total={reviewsQuery.data?.total ?? 0}
        page={page}
        pageSize={25}
        onPageChange={setPage}
        isLoading={reviewsQuery.isLoading}
        isFetching={reviewsQuery.isFetching}
        emptyTitle={zh ? '暂无待复核异常' : 'No reviews in queue'}
        emptyDescription={zh ? '所有账务异常与退款争议均已清空。' : 'All billing exceptions and refund disputes are clear.'}
        toolbarExtra={
          <NativeSelect
            aria-label={zh ? '筛选复核状态' : 'Filter review status'}
            value={statusFilter}
            onChange={e => {
              setStatusFilter(e.target.value as 'unresolved' | 'resolved' | 'all')
              setPage(1)
            }}
            size="sm"
          >
            <option value="unresolved">{zh ? '待处理' : 'Unresolved'}</option>
            <option value="resolved">{zh ? '已解决' : 'Resolved'}</option>
            <option value="all">{zh ? '全部' : 'All'}</option>
          </NativeSelect>
        }
      />

      <Dialog open={Boolean(selected)} onOpenChange={open => { if (!open) setSelected(null) }}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{zh ? '裁决账务复核' : 'Resolve Billing Review'}</DialogTitle>
            <DialogDescription>
              {selected?.periodConflict
                ? zh
                  ? '请显式选择一个权威服务时间窗口（默认不预选任何候选，避免误覆盖周期），再填写裁决依据。'
                  : 'Explicitly choose the authoritative service window interval (nothing is preselected) and record your reasoning.'
                : zh
                  ? '请填写可审计的裁决备注以关闭该账务复核项。'
                  : 'Record an audited resolution note for this billing item.'}
            </DialogDescription>
          </DialogHeader>
          {selected ? (
            <div className="space-y-3">
              {selected.periodConflict ? (
                <div className="space-y-2">
                  {[
                    ...selected.periodConflict.candidates,
                    ...(selected.periodConflict.newerCandidate
                      ? [
                          {
                            role: 'newer' as const,
                            starts: selected.periodConflict.newerCandidate.starts,
                            expires: selected.periodConflict.newerCandidate.expires,
                            observedAt: selected.periodConflict.newerCandidate.observedAt,
                            eventRef: selected.periodConflict.newerCandidate.eventRef,
                          },
                        ]
                      : []),
                  ].map(cand => {
                    const isPicked =
                      pickedCandidate?.role === cand.role &&
                      pickedCandidate.starts === cand.starts &&
                      pickedCandidate.expires === cand.expires
                    return (
                      <button
                        key={`${cand.role}:${cand.starts}:${cand.expires}`}
                        type="button"
                        aria-pressed={isPicked}
                        onClick={() => setPickedCandidate(isPicked ? null : cand)}
                        className={
                          isPicked
                            ? 'w-full rounded-xl bg-primary/8 p-3 text-left text-xs ring-2 ring-ring'
                            : 'w-full rounded-xl bg-card p-3 text-left text-xs ring-1 ring-foreground/10 hover:bg-muted/30'
                        }
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">{candidateRoleLabel(cand.role, zh)}</span>
                          {cand.eventRef ? (
                            <span className="font-mono text-[10px] text-muted-foreground">{cand.eventRef.slice(0, 16)}…</span>
                          ) : null}
                        </div>
                        <div className="mt-1 space-y-0.5 text-[11px] text-muted-foreground tabular-nums">
                          <div>
                            {zh ? '有效期' : 'Window'}: <span className="text-foreground">{formatEpochPrecise(cand.starts, locale)}</span>
                            {' → '}
                            <span className="text-foreground">{formatEpochPrecise(cand.expires, locale)}</span>
                          </div>
                          <div>
                            {zh ? '观测时间' : 'Observed'}: {formatEpochPrecise(cand.observedAt, locale)}
                          </div>
                        </div>
                      </button>
                    )
                  })}

                  {pickedCandidate ? (
                    <div className="flex items-center justify-between rounded-lg bg-accent/35 px-3 py-2 text-[11px] text-foreground">
                      <span>
                        {zh ? '当前已选：' : 'Selected: '}
                        {candidateRoleLabel(pickedCandidate.role, zh)}
                      </span>
                      <Button type="button" variant="ghost" size="sm" className="h-6 text-[11px]" onClick={() => setPickedCandidate(null)}>
                        {zh ? '取消选择' : 'Clear selection'}
                      </Button>
                    </div>
                  ) : (
                    <p className="text-[11px] font-medium text-warning-ink">
                      {zh ? '请至少点击选择一个候选周期后才能提交裁决。' : 'Select one candidate window to enable confirmation.'}
                    </p>
                  )}

                  {selected.periodConflict.queuedEventsCount > 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      {zh
                        ? `该周期另有 ${selected.periodConflict.queuedEventsCount} 条延期事件排队，将在选定权威窗口后按序重放结算。`
                        : `${selected.periodConflict.queuedEventsCount} additional deferred event(s) recorded for this cycle.`}
                    </p>
                  ) : null}
                </div>
              ) : null}
              <div className="space-y-1">
                <label htmlFor="review-resolution-note" className="text-xs font-medium text-foreground">
                  {zh ? '裁决备注（必填，2–200 字符）' : 'Resolution note (required, 2–200 characters)'}
                </label>
                <Textarea
                  id="review-resolution-note"
                  value={note}
                  maxLength={200}
                  rows={3}
                  onChange={e => setNote(e.target.value)}
                  placeholder={zh ? '说明采用该窗口的依据（如 Webhook 签名事件 ID、订单号、客户沟通结论）…' : 'Explain why this window or resolution is correct (event ID, ticket reference, customer confirmation)…'}
                />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSelected(null)}>
              {zh ? '取消' : 'Cancel'}
            </Button>
            <Button
              type="button"
              disabled={
                note.trim().length < 2 ||
                Boolean(selected?.periodConflict && !pickedCandidate) ||
                resolveMutation.isPending
              }
              onClick={() => resolveMutation.mutate()}
            >
              {zh ? '确认裁决' : 'Confirm Resolution'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
