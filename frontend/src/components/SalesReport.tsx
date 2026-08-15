import { useState, useEffect } from 'react'
import { api } from '../api'
import type { SalesReport, SalesSummary } from '../types'
import DailyKanban from './DailyKanban'

// All-time funnel tiles for the top summary strip (from /sales-reports/summary).
// Each lead falls into exactly one of follow_up/gmeet/next_year/ghosted/deal/rejected —
// see db.overall_funnel_stats for the classification rule.
const FUNNEL_TILES: { key: keyof SalesSummary; label: string; color: string; icon: string }[] = [
  { key: 'approached', label: 'Approached', color: 'bg-blue-500/20 text-blue-300 border-blue-500/30', icon: '📞' },
  { key: 'follow_up', label: 'Follow Up', color: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30', icon: '📋' },
  { key: 'gmeet', label: 'Gmeet', color: 'bg-green-500/20 text-green-300 border-green-500/30', icon: '🟢' },
  { key: 'next_year', label: 'Next Year', color: 'bg-gray-500/20 text-gray-300 border-gray-500/30', icon: '⚪' },
  { key: 'ghosted', label: 'Ghosted', color: 'bg-red-500/20 text-red-300 border-red-500/30', icon: '⚫' },
  { key: 'deal', label: 'Deal', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', icon: '✅' },
  { key: 'rejected', label: 'Rejected', color: 'bg-rose-500/20 text-rose-300 border-rose-500/30', icon: '🚫' },
]

// Legacy manual-list categories (tied to the old report_data JSON shape — unrelated
// to the funnel tiles above, kept separate so that shape doesn't need 'approached'/'rejected').
const CATEGORIES = [
  { key: 'follow_up', label: 'Follow Up', color: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30', icon: '📋' },
  { key: 'gmeet', label: 'Gmeet', color: 'bg-green-500/20 text-green-300 border-green-500/30', icon: '🟢' },
  { key: 'next_year', label: 'Next Year', color: 'bg-gray-500/20 text-gray-300 border-gray-500/30', icon: '⚪' },
  { key: 'ghosted', label: 'Ghosted', color: 'bg-red-500/20 text-red-300 border-red-500/30', icon: '⚫' },
  { key: 'deal', label: 'Deal', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', icon: '✅' },
]

// Legacy fallback: read-only view of a period's original manual lists (report_data),
// kept so historical periods entered before the Kanban still show their content.
function parseReportData(data: string): Record<string, (string | number)[]> {
  try {
    const parsed = JSON.parse(data)
    const out: Record<string, (string | number)[]> = {}
    for (const [k, v] of Object.entries(parsed)) {
      out[k] = Array.isArray(v) ? v.filter(x => x !== null && x !== undefined && x !== '') : []
    }
    return out
  } catch { return {} }
}

function LegacyManualLists({ reportData }: { reportData: string }) {
  const [open, setOpen] = useState(false)
  const data = parseReportData(reportData)
  const total = Object.values(data).reduce((n, arr) => n + arr.length, 0)
  if (total === 0) return null
  return (
    <div className="mt-4 pt-3 border-t border-[#222d34]">
      <button onClick={() => setOpen(!open)}
        className="text-xs font-semibold text-[#8696a0] uppercase tracking-wide hover:text-[#e9edef]">
        {open ? '▼' : '▶'} 📇 Manual Lists (legacy · read-only · {total})
      </button>
      {open && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mt-3">
          {CATEGORIES.map(cat => {
            const items = data[cat.key] || []
            return (
              <div key={cat.key}>
                <div className={`text-[11px] font-semibold mb-2 px-2 py-0.5 rounded-full inline-block border ${cat.color}`}>
                  {cat.icon} {cat.label} ({items.length})
                </div>
                {items.length === 0 && <div className="text-[11px] text-[#667781] italic px-1">—</div>}
                <ol className="list-none space-y-0.5">
                  {items.map((item, i) => (
                    <li key={i} className="text-[11px] text-[#d1d7db] px-1 py-0.5 flex gap-1.5">
                      <span className="text-[#667781] shrink-0">{i + 1}.</span>
                      <span className="truncate">{String(item)}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function SalesReportPage({ onOpenHistory, onOpenAnalytics }: { onOpenHistory?: () => void; onOpenAnalytics?: () => void }) {
  const [reports, setReports] = useState<SalesReport[]>([])
  const [summary, setSummary] = useState<SalesSummary | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [notes, setNotes] = useState('')

  useEffect(() => { loadData() }, [])

  async function loadData() {
    const [reportsData, summaryData] = await Promise.all([
      api.listSalesReports(),
      api.getSalesSummary(),
    ])
    setReports(reportsData)
    setSummary(summaryData)
  }

  function openNewForm() {
    setEditId(null); setPeriodStart(''); setPeriodEnd(''); setNotes(''); setShowForm(true)
  }
  function openEdit(r: SalesReport) {
    setEditId(r.id); setPeriodStart(r.period_start); setPeriodEnd(r.period_end); setNotes(r.notes || ''); setShowForm(true)
  }
  async function handleSave() {
    if (!periodStart || !periodEnd) return
    if (editId) await api.updateSalesReport(editId, { period_start: periodStart, period_end: periodEnd, notes })
    else await api.createSalesReport({ period_start: periodStart, period_end: periodEnd, report_data: '{}', notes })
    setShowForm(false); loadData()
  }
  async function handleDelete(id: number) {
    if (!window.confirm('Delete this weekly period? (The leads & their activity are NOT deleted.)')) return
    await api.deleteSalesReport(id); loadData()
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#0b141a]">
      <div className="flex items-center justify-between flex-wrap gap-2 px-3 sm:px-6 py-3 sm:py-4 border-b border-[#222d34]">
        <h1 className="text-base sm:text-xl font-bold text-[#e9edef]">📊 Sales Progress Report</h1>
        <div className="flex items-center gap-2">
          <button onClick={onOpenAnalytics}
            className="px-3 sm:px-4 py-2 border border-[#222d34] text-[#8696a0] rounded-lg text-xs sm:text-sm font-semibold hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors">
            📈 <span className="hidden sm:inline">Conversion </span>Analytics
          </button>
          <button onClick={onOpenHistory}
            className="px-3 sm:px-4 py-2 border border-[#222d34] text-[#8696a0] rounded-lg text-xs sm:text-sm font-semibold hover:text-[#e9edef] hover:bg-[#2a3942] transition-colors">
            🕓 <span className="hidden sm:inline">Activity </span>History
          </button>
          <button onClick={openNewForm}
            className="px-3 sm:px-4 py-2 bg-[#00a884] text-white rounded-lg text-xs sm:text-sm font-semibold hover:bg-[#06cf9c] transition-colors whitespace-nowrap">
            + New Week
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-6">
        {/* Global summary — all-time funnel, one lead counted in exactly one bucket */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 sm:gap-3">
          <div className="bg-[#1f2c33] rounded-xl p-3 sm:p-4 border border-[#222d34]">
            <div className="text-[11px] sm:text-xs text-[#8696a0] uppercase tracking-wide">Total Leads</div>
            <div className="text-xl sm:text-2xl font-bold text-[#e9edef] mt-1">{summary?.total_leads || 0}</div>
          </div>
          {FUNNEL_TILES.map(cat => (
            <div key={cat.key} className={`rounded-xl p-3 sm:p-4 border ${cat.color}`}>
              <div className="text-[11px] sm:text-xs uppercase tracking-wide opacity-80">{cat.icon} {cat.label}</div>
              <div className="text-xl sm:text-2xl font-bold mt-1">{summary?.[cat.key] ?? 0}</div>
            </div>
          ))}
        </div>

        {/* New / Edit weekly period */}
        {showForm && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => setShowForm(false)}>
            <div className="bg-[#1f2c33] rounded-xl p-4 sm:p-6 w-full max-w-[520px] max-h-[90dvh] overflow-y-auto border border-[#222d34]" onClick={e => e.stopPropagation()}>
              <h2 className="text-lg font-bold text-[#e9edef] mb-4">{editId ? 'Edit Week' : 'New Week'}</h2>
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div>
                  <label className="text-xs text-[#8696a0] block mb-1">Period Start</label>
                  <input type="date" value={periodStart} onChange={e => setPeriodStart(e.target.value)}
                    className="w-full bg-[#2a3942] text-[#e9edef] rounded-lg px-3 py-2 border border-[#222d34] text-sm" />
                </div>
                <div>
                  <label className="text-xs text-[#8696a0] block mb-1">Period End</label>
                  <input type="date" value={periodEnd} onChange={e => setPeriodEnd(e.target.value)}
                    className="w-full bg-[#2a3942] text-[#e9edef] rounded-lg px-3 py-2 border border-[#222d34] text-sm" />
                </div>
              </div>
              <div className="mb-4">
                <label className="text-xs text-[#8696a0] block mb-1">Notes</label>
                <input type="text" value={notes} onChange={e => setNotes(e.target.value)}
                  className="w-full bg-[#2a3942] text-[#e9edef] rounded-lg px-3 py-2 border border-[#222d34] text-sm" />
              </div>
              <div className="text-[10px] text-[#667781] mb-3">
                A week is a container — its board fills automatically from the daily Kanban (interactions logged that week).
              </div>
              <div className="flex gap-2 justify-end">
                <button onClick={() => setShowForm(false)}
                  className="px-4 py-2 text-sm text-[#8696a0] hover:text-[#e9edef]">Cancel</button>
                <button onClick={handleSave}
                  className="px-4 py-2 bg-[#00a884] text-white rounded-lg text-sm font-semibold hover:bg-[#06cf9c]">
                  {editId ? 'Update' : 'Create'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Weekly period cards — content is AUTO from the Kanban activity (read-only) */}
        {reports.map(report => (
          <div key={report.id} className="bg-[#1f2c33] rounded-xl border border-[#222d34] overflow-hidden">
            <div className="flex items-center justify-between flex-wrap gap-2 px-3 sm:px-5 py-3 bg-[#2a3942] border-b border-[#222d34]">
              <div className="flex items-center gap-2 sm:gap-3 flex-wrap min-w-0">
                <span className="text-sm font-semibold text-[#e9edef]">📅 {report.period_start} — {report.period_end}</span>
                {report.notes && <span className="text-xs text-[#8696a0]">— {report.notes}</span>}
              </div>
              <div className="flex gap-1">
                <button onClick={() => openEdit(report)}
                  className="px-3 py-1 text-xs text-[#8696a0] hover:text-[#e9edef] border border-[#222d34] rounded">Edit</button>
                <button onClick={() => handleDelete(report.id)}
                  className="px-3 py-1 text-xs text-red-400 hover:text-red-300 border border-[#222d34] rounded">Delete</button>
              </div>
            </div>
            <div className="p-2 sm:p-5">
              <DailyKanban start={report.period_start} end={report.period_end} />
              <LegacyManualLists reportData={report.report_data} />
            </div>
          </div>
        ))}

        {reports.length === 0 && !showForm && (
          <div className="text-center text-[#667781] py-20">
            <div className="text-4xl mb-3">📊</div>
            <p>Belum ada periode. Klik "+ New Week" untuk mulai.</p>
          </div>
        )}
      </div>
    </div>
  )
}
