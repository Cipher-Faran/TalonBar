import { useEffect, useState } from 'react'
import {
  ChevronRight,
  FileText,
  Keyboard,
  Layers,
  NotebookPen,
  Play,
  Sparkles,
  Timer,
  Wand2,
  X,
  Zap,
} from 'lucide-react'
import { api } from '../lib/bridge'
import { errorMessage } from '../lib/errors'
import type { Macro, PanelId } from '../lib/types'

interface ToolsPanelProps {
  onOpen: (panel: PanelId) => void
  onOpenWalkthrough: () => void
  onClose: () => void
  onToast: (text: string, tone?: 'ok' | 'error' | 'info') => void
}

const TOOLS: { id: PanelId; title: string; desc: string; icon: typeof Wand2 }[] = [
  { id: 'converter', title: 'Image & File Converter', desc: 'PNG, JPG, WEBP, BMP, ICO · PDF ↔ images · docs to PDF', icon: Wand2 },
  { id: 'pdf', title: 'PDF Studio', desc: 'Merge PDFs, reorder pages, extract ranges', icon: Layers },
  { id: 'bg', title: 'Background Remover', desc: 'Offline AI cutout · transparent PNG · copy to clipboard', icon: Sparkles },
  { id: 'macros', title: 'Workspace Macros', desc: 'Launch apps, folders and URLs in one click', icon: Zap },
  { id: 'scratchpad', title: 'Scratchpad', desc: 'Quick notes, saved automatically on this PC', icon: NotebookPen },
  { id: 'pomodoro', title: 'Pomodoro Timer', desc: '25 / 5 focus timer with a subtle progress ring', icon: Timer },
]

export function ToolsPanel({ onOpen, onOpenWalkthrough, onClose, onToast }: ToolsPanelProps) {
  const [macros, setMacros] = useState<Macro[]>([])
  const [runningId, setRunningId] = useState<string | null>(null)

  useEffect(() => {
    api.listMacros().then(setMacros).catch(() => setMacros([]))
  }, [])

  const runMacro = async (macro: Macro) => {
    setRunningId(macro.id)
    try {
      const result = await api.runMacro(macro.id)
      const skipped = result.skipped.length ? ` · skipped: ${result.skipped.join(', ')}` : ''
      onToast(`Launched ${macro.name} (${result.launched} item${result.launched === 1 ? '' : 's'})${skipped}`, 'ok')
    } catch (error) {
      onToast(errorMessage(error), 'error')
    } finally {
      setRunningId(null)
    }
  }

  return (
    <section className="panel" aria-label="Quick tools">
      <div className="panel-head">
        <div>
          <div className="panel-title">
            <Zap size={15} /> Quick tools
          </div>
          <div className="panel-sub">Everything runs locally on this PC. Press Ctrl + H for the quick guide.</div>
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn btn-ghost btn-sm" onClick={onOpenWalkthrough} title="Open the shortcut guide (Ctrl + H)">
            <Keyboard size={14} /> Guide
          </button>
          <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close quick tools">
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="tool-grid stagger">
        {TOOLS.map((tool, index) => (
          <button
            key={tool.id}
            className="tool-card"
            style={{ animationDelay: `${index * 45}ms` }}
            onClick={() => onOpen(tool.id)}
          >
            <span className="tool-icon">
              <tool.icon size={17} />
            </span>
            <span className="grow">
              <span className="t" style={{ display: 'block' }}>
                {tool.title}
              </span>
              <span className="d" style={{ display: 'block' }}>
                {tool.desc}
              </span>
            </span>
            <ChevronRight size={15} />
          </button>
        ))}
      </div>

      {macros.length > 0 && (
        <>
          <div className="section-label" style={{ marginTop: 14 }}>
            <Zap size={12} /> One-click macros
          </div>
          <div className="row wrap stagger" style={{ gap: 6 }}>
            {macros.map((macro) => (
              <button
                key={macro.id}
                className="pill-action"
                onClick={() => runMacro(macro)}
                disabled={runningId === macro.id}
                title={macro.items.join(' · ')}
              >
                <Play size={11} /> {macro.name}
                <span style={{ opacity: 0.65, fontWeight: 500 }}>· {macro.items.length}</span>
              </button>
            ))}
            <button className="pill-action" onClick={() => onOpen('macros')} style={{ background: 'var(--field)', borderColor: 'var(--border)', color: 'var(--muted)' }}>
              <FileText size={11} /> Edit macros
            </button>
          </div>
        </>
      )}
    </section>
  )
}
