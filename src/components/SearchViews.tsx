import {
  AlertTriangle,
  AppWindow,
  Check,
  Copy,
  Folder,
  Loader2,
  Square,
  Terminal,
} from 'lucide-react'
import { DEV_COMMANDS } from '../lib/commands'
import { formatNumber, type CalcResult } from '../lib/calc'
import { baseName } from '../lib/format'
import type { CommandCard, LauncherItem } from '../lib/types'

interface SearchResultsProps {
  results: LauncherItem[]
  selected: number
  loading: boolean
  onHover: (index: number) => void
  onOpen: (item: LauncherItem) => void
}

export function SearchResults({ results, selected, loading, onHover, onOpen }: SearchResultsProps) {
  if (loading && results.length === 0) {
    return (
      <div className="empty">
        <Loader2 size={18} className="spin" />
        Searching…
      </div>
    )
  }
  if (results.length === 0) {
    return (
      <div className="empty">
        <AppWindow size={20} />
        No app or folder matches this search.
      </div>
    )
  }
  return (
    <div>
      <div className="section-label">Apps &amp; folders</div>
      <div className="stack stagger" style={{ gap: 2 }}>
        {results.map((item, index) => (
          <button
            key={item.id}
            className={`result-row ${index === selected ? 'sel' : ''}`}
            style={{ animationDelay: `${Math.min(index, 8) * 28}ms` }}
            onMouseEnter={() => onHover(index)}
            onClick={() => onOpen(item)}
          >
            <span className="icon-box">
              {item.kind === 'folder' || item.kind === 'pinned' ? <Folder size={15} /> : <AppWindow size={15} />}
            </span>
            <span className="grow">
              <span className="name" style={{ display: 'block' }}>
                {item.name}
              </span>
              <span className="meta" style={{ display: 'block' }}>
                {item.path}
              </span>
            </span>
            {index === selected && <span className="kbd">Enter ↵</span>}
          </button>
        ))}
      </div>
      <div className="hint" style={{ marginTop: 8, paddingLeft: 4 }}>
        ↑ ↓ to move · Enter to open · Esc to close
      </div>
    </div>
  )
}

interface CommandViewProps {
  query: string
  busy: boolean
  card: CommandCard | null
  onPick: (usage: string) => void
  onKill: (pid: number) => void
  onCopy: (text: string) => void
}

export function CommandView({ query, busy, card, onPick, onKill, onCopy }: CommandViewProps) {
  const typed = query.replace(/^>\s*/, '').trim()
  const firstToken = typed.split(/\s+/)[0]?.toLowerCase() ?? ''
  const showSuggestions = typed.length === 0 || !typed.includes(' ')
  const suggestions = DEV_COMMANDS.filter((c) => c.cmd.startsWith(firstToken))

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div>
        <div className="section-label">
          <Terminal size={12} /> Developer &amp; system commands
        </div>
        {showSuggestions ? (
          <div className="stack stagger" style={{ gap: 1 }}>
            {suggestions.length === 0 && (
              <div className="hint" style={{ padding: '4px 6px' }}>
                Unknown command. Try &gt;ip, &gt;port, &gt;kill, &gt;lock, &gt;sleep or &gt;empty-bin.
              </div>
            )}
            {suggestions.map((c, index) => (
              <button
                key={c.cmd}
                className="command-row"
                style={{ animationDelay: `${index * 35}ms` }}
                onClick={() => onPick(c.usage)}
              >
                <span className="cmd">{c.usage}</span>
                <span className="desc">{c.desc}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="hint" style={{ paddingLeft: 4 }}>
            Press Enter to run <span className="mono">{typed || '…'}</span>
          </div>
        )}
      </div>

      {busy && (
        <div className="card row">
          <Loader2 size={15} className="spin" style={{ color: 'var(--accent)' }} />
          <span className="hint">Running command…</span>
        </div>
      )}

      {card && !busy && (
        <div className={`card ${card.tone ?? ''}`}>
          <div className="row" style={{ marginBottom: 6 }}>
            {card.tone === 'error' ? (
              <AlertTriangle size={15} style={{ color: 'var(--bad)' }} />
            ) : card.tone === 'ok' ? (
              <Check size={15} style={{ color: 'var(--good)' }} />
            ) : (
              <Terminal size={15} style={{ color: 'var(--accent)' }} />
            )}
            <span style={{ fontWeight: 700, fontSize: 12.5 }}>{card.title}</span>
            <span className="grow" />
            {card.copy && (
              <button className="btn btn-soft btn-sm" onClick={() => onCopy(card.copy!)}>
                <Copy size={12} /> Copy
              </button>
            )}
            {card.canKill && card.pid != null && (
              <button className="btn btn-danger btn-sm" onClick={() => onKill(card.pid!)}>
                <Square size={11} /> Kill process
              </button>
            )}
          </div>
          {card.lines.map((line, index) => (
            <div className="kv" key={`${line.label}-${index}`}>
              <span className="k">{line.label}</span>
              <span className={`v ${line.mono ? 'mono' : ''}`}>{line.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

interface CalcViewProps {
  query: string
  result: CalcResult
  onCopy: (text: string) => void
}

export function CalcView({ query, result, onCopy }: CalcViewProps) {
  const expression = query.replace(/^=/, '').trim()
  if (!result.ok) {
    return (
      <div className="stack">
        <div className="section-label">Calculator</div>
        <div className="card">
          <div className="hint">{result.error}</div>
        </div>
      </div>
    )
  }
  const formatted = formatNumber(result.value)
  return (
    <div className="stack">
      <div className="section-label">Calculator</div>
      <div className="card ok">
        <div className="row">
          <div className="grow">
            <div className="hint mono" style={{ marginBottom: 2 }}>
              {expression || '0'} =
            </div>
            <div className="num calc-value" key={formatted} style={{ fontSize: 24, fontWeight: 750, letterSpacing: '-0.02em' }}>
              {formatted}
            </div>
          </div>
          <button className="btn btn-soft" onClick={() => onCopy(formatted)}>
            <Copy size={13} /> Copy
          </button>
        </div>
        <div className="hint" style={{ marginTop: 8 }}>
          Press Enter to copy the result.
        </div>
      </div>
    </div>
  )
}

export function droppedNames(files: string[]): string {
  return files.map((file) => baseName(file)).join(', ')
}
