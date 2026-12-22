import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, Lock, RefreshCw, Search } from 'lucide-react'
import { useContext, useEffect, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { AdminApiError, formatAdminError } from '../../admin/ui/api'
import { AdminSessionContext } from '../../admin/ui/context'
import { cn } from '../../lib/cn'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Skeleton } from '../ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'
import { EmptyState } from './EmptyState'
import { useAdminLocale } from '../../admin/ui/i18n'

export interface DataTableColumn<T> {
  readonly id: string
  readonly header: ReactNode
  readonly cell: (row: T) => ReactNode
  readonly className?: string
  readonly headerClassName?: string
}

export interface DataTableProps<T> {
  readonly columns: readonly DataTableColumn<T>[]
  readonly rows: readonly T[]
  readonly getRowId: (row: T) => string
  readonly total: number
  readonly page: number
  readonly pageSize: number
  readonly onPageChange: (nextPage: number) => void
  readonly searchValue?: string
  readonly onSearchChange?: (nextSearch: string) => void
  readonly searchPlaceholder?: string
  readonly toolbarExtra?: ReactNode
  readonly isLoading?: boolean
  readonly isFetching?: boolean
  readonly error: Error | null
  readonly onRetry?: () => void
  readonly emptyTitle?: string
  readonly emptyDescription?: string
  readonly onRowClick?: (row: T) => void
  /** Set false when embedded inside an existing Card to avoid double nested card frames. */
  readonly framed?: boolean
  readonly className?: string
}

const INTERACTIVE_SELECTOR = 'a,button,input,select,textarea,label,[role="switch"],[role="button"],[data-interactive]'

/**
 * Controlled server-paginated table with 300ms debounced search, zero-flicker background refetch
 * indicator, responsive horizontal scroll, and deep-linkable pagination state.
 */
export function DataTable<T>({
  columns,
  rows,
  getRowId,
  total,
  page,
  pageSize,
  onPageChange,
  searchValue,
  onSearchChange,
  searchPlaceholder: searchPlaceholderProp,
  toolbarExtra,
  isLoading = false,
  isFetching = false,
  error,
  onRetry,
  emptyTitle: emptyTitleProp,
  emptyDescription: emptyDescriptionProp,
  onRowClick,
  framed = true,
  className,
}: DataTableProps<T>) {
  const { locale, t } = useAdminLocale()
  const searchPlaceholder = searchPlaceholderProp ?? t('common.search')
  const emptyTitle = emptyTitleProp ?? t('common.noRecords')
  const emptyDescription = emptyDescriptionProp ?? t('common.noRecordsDesc')

  const session = useContext(AdminSessionContext)?.session
  const principal = session?.principal
  const environment = session?.environment
  const [localSearch, setLocalSearch] = useState(searchValue ?? '')
  // The query owns the rows. Only retain them for the same principal and
  // environment, and never carry a placeholder over to a new search URL.
  // On route remount the new query observer can already have a result for
  // this exact key in the verified workspace. Keep its height during refetch.
  const [rowScope, setRowScope] = useState<{
    principal: typeof principal
    environment: typeof environment
    searchValue?: string
  } | undefined>(() => principal && !isLoading && !error && rows.length
    ? { principal, environment, searchValue }
    : undefined)

  useEffect(() => {
    if (isLoading || error) setRowScope(undefined)
    else if (!isFetching) setRowScope({ principal, environment, searchValue })
  }, [principal, environment, searchValue, isLoading, isFetching, error])

  useEffect(() => {
    setLocalSearch(searchValue ?? '')
  }, [searchValue])

  useEffect(() => {
    if (!onSearchChange) return
    if (localSearch === (searchValue ?? '')) return
    const timer = window.setTimeout(() => {
      setRowScope(scope => scope && { ...scope, searchValue: localSearch })
      onSearchChange(localSearch)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [localSearch, onSearchChange, searchValue])

  // keepPreviousData also spans filter changes. Trust its total only for a page
  // change initiated here, without keeping a separate copy of private results.
  const [target, setTarget] = useState<{
    page: number
    pageSize: number
    searchValue?: string
    session: typeof session
  }>()

  const paging = isFetching && !isLoading && !error && rows.length > 0 && total > 0 &&
    target?.page === page && target.pageSize === pageSize && target.searchValue === searchValue && target.session === session
  const waiting = isLoading || (isFetching && !paging && !error)
  const refreshing = waiting && !isLoading && rows.length > 0 && rowScope &&
    rowScope.principal === principal && rowScope.environment === environment && rowScope.searchValue === searchValue
  const totalPages = error || waiting ? null : Math.max(1, Math.ceil(total / Math.max(1, pageSize)))
  const effectivePage = totalPages === null ? page : Math.min(Math.max(1, page), totalPages)

  useEffect(() => {
    if (target && !paging) setTarget(undefined)
  }, [target, paging])

  useEffect(() => {
    if (effectivePage !== page) onPageChange(effectivePage)
  }, [effectivePage, page, onPageChange])

  function requestPage(next: number) {
    // Prev can still be used while a new search has no confirmed total.
    setTarget(totalPages === null ? undefined : { page: next, pageSize, searchValue, session })
    onPageChange(next)
  }

  const startIdx = total === 0 ? 0 : (effectivePage - 1) * pageSize + 1
  const endIdx = total === 0 ? 0 : Math.min(total, effectivePage * pageSize)
  const updating = isFetching && !isLoading ? (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
      {t('common.updating')}
    </span>
  ) : null

  function isFromInnerControl(target: EventTarget | null): boolean {
    return target instanceof Element && Boolean(target.closest(INTERACTIVE_SELECTOR))
  }

  function handleRowClick(row: T) {
    return (event: MouseEvent<HTMLTableRowElement>) => {
      if (isFromInnerControl(event.target)) return
      onRowClick?.(row)
    }
  }

  function handleRowKeyDown(row: T) {
    return (event: KeyboardEvent<HTMLTableRowElement>) => {
      if (event.target !== event.currentTarget) return
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        onRowClick?.(row)
      }
    }
  }

  return (
    <div data-slot="data-table" className={cn('space-y-3', className)}>
      {(onSearchChange || toolbarExtra) ? (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          {onSearchChange ? (
            <div className="relative w-full sm:max-w-xs">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={localSearch}
                onChange={e => setLocalSearch(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className={cn('pl-9', refreshing && 'pr-24')}
              />
              {refreshing ? (
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2">{updating}</span>
              ) : null}
            </div>
          ) : (
            <div />
          )}
          <div className="flex flex-wrap items-center gap-2">
            {paging || refreshing ? null : updating}
            {toolbarExtra}
          </div>
        </div>
      ) : null}

      <div
        className={
          framed
            ? 'overflow-hidden rounded-[var(--radius-card)] border-[length:var(--card-border-width)] border-[var(--card-border-color)] bg-card [box-shadow:var(--card-shadow)]'
            : 'min-w-0'
        }
      >
        <Table className={framed ? undefined : 'rounded-none'}>
          <TableHeader>
            <TableRow>
              {columns.map(col => (
                <TableHead key={col.id} className={col.headerClassName}>
                  {col.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {waiting && !refreshing ? (
              Array.from({ length: Math.min(pageSize, 6) }, (_, idx) => `sk-${idx}`).map(skKey => (
                <TableRow key={skKey}>
                  {columns.map(col => (
                    <TableCell key={`${skKey}-${col.id}`}>
                      <Skeleton className="h-4 w-full max-w-[160px]" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : error ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="p-6">
                  {error instanceof AdminApiError && error.status === 403 ? (
                    <EmptyState
                      icon={Lock}
                      title={locale === 'zh' ? '当前账号无权查看此列表' : 'Permission required'}
                      description={
                        locale === 'zh'
                          ? '你的角色尚未授予此模块的只读权限，请联系站点所有者分配对应角色。'
                          : 'Your administrator role does not include read access to this resource.'
                      }
                      className="border-0 bg-transparent py-6"
                    />
                  ) : (
                    <EmptyState
                      icon={AlertTriangle}
                      title={locale === 'zh' ? '数据加载失败' : 'Failed to load data'}
                      description={formatAdminError(error, locale === 'zh' ? '请检查网络连接后重试。' : 'Check your connection and try again.')}
                      action={
                        onRetry ? (
                          <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={onRetry}>
                            <RefreshCw className="size-3.5" aria-hidden="true" />
                            {locale === 'zh' ? '重试' : 'Retry'}
                          </Button>
                        ) : undefined
                      }
                      className="border-0 bg-transparent py-6"
                    />
                  )}
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="p-6">
                  <EmptyState
                    title={emptyTitle}
                    description={emptyDescription}
                    className="border-0 bg-transparent py-6"
                  />
                </TableCell>
              </TableRow>
            ) : (
              rows.map(row => (
                <TableRow
                  key={getRowId(row)}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={onRowClick ? handleRowKeyDown(row) : undefined}
                  className={
                    onRowClick
                      ? 'cursor-pointer hover:bg-muted/45 focus-visible:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
                      : undefined
                  }
                  onClick={onRowClick ? handleRowClick(row) : undefined}
                >
                  {columns.map(col => (
                    <TableCell key={col.id} className={col.className}>
                      {col.cell(row)}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 bg-muted/25 px-4 py-2.5 text-xs text-muted-foreground">
          {/* Keep the controls in place even when the toolbar would wrap on a narrow screen. */}
          <span className="relative tabular-nums">
            <span className={paging || refreshing ? 'invisible' : undefined}>
              {totalPages === null && !refreshing ? null : locale === 'zh'
                ? `共 ${total} 条，当前显示 ${startIdx}–${endIdx} 条`
                : `Showing ${startIdx}–${endIdx} of ${total}`}
            </span>
            {paging || (refreshing && !onSearchChange) ? <span className="absolute inset-0">{updating}</span> : null}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1 px-2.5"
              disabled={effectivePage <= 1}
              onClick={() => requestPage(effectivePage - 1)}
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              {t('common.prev')}
            </Button>
            <span className="px-2 tabular-nums">
              {effectivePage} / {totalPages ?? '—'}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1 px-2.5"
              disabled={totalPages === null || effectivePage >= totalPages}
              onClick={() => requestPage(effectivePage + 1)}
            >
              {t('common.next')}
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
