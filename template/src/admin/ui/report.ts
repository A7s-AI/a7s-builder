import { useQuery } from '@tanstack/react-query'
import { adminFetch, hasAdminCapability } from './api'
import { useAdminSession } from './context'

export interface BreakdownItem {
  key: string
  visitors: number
  pageviews: number
}

interface ReportTotals {
  visitors: number
  pageviews: number
  aiVisits: number
  referred: number
  usd: number | null
}

export interface A7sReportResponse {
  status: string
  period?: { from: string; to: string }
  previous?: { from: string; to: string }
  timezone?: string
  current?: ReportTotals
  sections?: {
    previous?: ReportTotals | null
    visitors?: Array<{ date: string; value: { human: number; ai: number } | null }>
    channel?: { items: BreakdownItem[] }
    page?: { items: BreakdownItem[] }
    country?: { items: BreakdownItem[] }
    device?: { items: BreakdownItem[] }
    actions?: {
      samples?: { human: number; ai: number }
      downloads?: { human: number; ai: number }
      completed?: { human: number; ai: number }
      byChannel?: Array<{ key: string; pageviews: number; downloads: number }>
    }
    bots?: number
  }
}

export function useAdminReport(days: 7 | 14 | 30) {
  const { session } = useAdminSession()
  const enabled = hasAdminCapability(session, 'admin.analytics.read')
  return useQuery({
    queryKey: ['admin-a7s-report', session.principal.actorId, session.environment, days, enabled],
    enabled,
    queryFn: () => adminFetch<A7sReportResponse>('/api/admin/analytics/report', { query: { days } }),
  })
}
