import { useEffect, useState } from 'react'
import { Check, Pencil, Play, Plus, Trash2, X, Zap } from 'lucide-react'
import { api } from '../lib/bridge'
import { errorMessage } from '../lib/errors'
import type { Macro, MacroDraft } from '../lib/types'

type Tone = 'ok' | 'error' | 'info'

interface MacrosPanelProps {
  draft: MacroDraft | null
  onDraftChange: (draft: MacroDraft | null) => void
  onClose: () => void
  onToast: (text: string, tone?: Tone) => void
}

export function MacrosPanel({ draft, onDraftChange, onClose, onToast }: MacrosPanelProps) {
  const [macros, setMacros] = useState<Macro[]>([])
  const [loading, setLoading] = useState(true)
  const [runningId, setRunningId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .listMacros()
      .then(setMacros)
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [])

  const persist = async (next: Macro[]) => {
    setMacros(next)
    try {
      await api.saveMacros(next)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const startNew = () => onDraftChange({ id: null, name: '', items: '' })
  const startEdit = (macro: Macro) => onDraftChange({ id: macro.id, name: macro.name, items: macro.items.join('\n') })

  const saveDraft = async () => {
    if (!draft) return
    const name = draft.name.trim()
    const items = draft.items
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    if (!name) {
      onToast('Give the macro a name', 'error')
      return
    }
    if (items.length === 0) {
      onToast('Add at least one app, folder or URL', 'error')
      return
    }
    if (draft.id) {
      await persist(macros.map((m) => (m.id === draft.id ? { ...m, name, items } : m)))
      onToast(`Updated ${name}`, 'ok')
    } else {
      const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'macro'}-${Date.now().toString(36)}`
      await persist([...macros, { id, name, items }])
      onToast(`Saved ${name}`, 'ok')
    }
    onDraftChange(null)
  }

  const run = async (macro: Macro) => {
    setRunningId(macro.id)
    setError(null)
    try {
      const result = await api.runMacro(macro.id)
      const skipped = result.skipped.length ? ` · skipped: ${result.skipped.join(', ')}` : ''
      onToast(`Launched ${macro.name} (${result.launched} item${result.launched === 1 ? '' : 's'})${skipped}`, result.launched > 0 ? 'ok' : 'error')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setRunningId(null)
    }
  }

  return (
    <section className="panel" aria-label="Workspace macros">
      <div className="panel-head">
        <div>
          <div className="panel-title">
            <Zap size={15} /> Workspace Macros
          </div>
          <div className="panel-sub">
            One click launches a group of apps, folders and URLs. Use app names (e.g. code), full paths, or https:// links.
          </div>
        </div>
        <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close macros">
          <X size={16} />
        </button>
      </div>

      <div className="stack stagger" style={{ gap: 8 }}>
        {loading ? (
          <div className="hint">Loading macros…</div>
        ) : macros.length === 0 && !draft ? (
          <div className="empty card">
            <Zap size={20} />
            No macros yet. Create your first one.
          </div>
        ) : (
          macros.map((macro) => (
            <div className="macro-item" key={macro.id}>
              <span className="tool-icon" style={{ width: 30, height: 30, borderRadius: 10 }}>
                <Zap size={15} />
              </span>
              <div className="grow">
                <div className="macro-name">{macro.name}</div>
                <div className="macro-items" title={macro.items.join(' · ')}>
                  {macro.items.join(' · ')}
                </div>
              </div>
              <button className="btn btn-primary btn-sm" onClick={() => run(macro)} disabled={runningId === macro.id}>
                <Play size={12} /> {runningId === macro.id ? 'Launching…' : 'Run'}
              </button>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => startEdit(macro)} title="Edit macro">
                <Pencil size={13} />
              </button>
              <button
                className="btn btn-ghost btn-icon btn-sm"
                onClick={() => persist(macros.filter((m) => m.id !== macro.id))}
                title="Delete macro"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))
        )}

        {draft ? (
          <div className="card stack" style={{ gap: 8 }}>
            <div className="field-label">{draft.id ? 'Edit macro' : 'New macro'}</div>
            <input
              className="input"
              value={draft.name}
              onChange={(event) => onDraftChange({ ...draft, name: event.target.value })}
              placeholder="Macro name, e.g. Dev Mode"
              spellCheck={false}
            />
            <textarea
              className="textarea"
              style={{ minHeight: 96 }}
              value={draft.items}
              onChange={(event) => onDraftChange({ ...draft, items: event.target.value })}
              placeholder={'One item per line, e.g.\ncode\nwt\nhttps://github.com\nD:\\Projects'}
              spellCheck={false}
            />
            <div className="row wrap">
              <button className="btn btn-primary" onClick={saveDraft}>
                <Check size={14} /> Save macro
              </button>
              <button className="btn btn-ghost" onClick={() => onDraftChange(null)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div>
            <button className="btn btn-soft" onClick={startNew}>
              <Plus size={14} /> New macro
            </button>
          </div>
        )}

        {error && <div className="error-text">{error}</div>}
      </div>
    </section>
  )
}
