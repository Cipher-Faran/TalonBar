import {
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Layers,
  Scissors,
  Sparkles,
  Upload,
  Wand2,
  X,
} from 'lucide-react'
import { baseName, fileKind, kindLabel, type FileKind } from '../lib/format'

export type ShelfActionKind =
  | 'convert-images'
  | 'remove-bg'
  | 'images-to-pdf'
  | 'merge-pdf'
  | 'extract-pdf'
  | 'pdf-to-images'
  | 'doc-to-pdf'

export interface ShelfAction {
  kind: ShelfActionKind
  files: string[]
}

interface ActionDef {
  kind: ShelfActionKind
  label: string
  icon: typeof Sparkles
}

const ACTIONS: Record<Exclude<FileKind, 'other'>, ActionDef[]> = {
  image: [
    { kind: 'remove-bg', label: 'Remove BG', icon: Sparkles },
    { kind: 'convert-images', label: 'Convert Format', icon: Wand2 },
    { kind: 'images-to-pdf', label: 'Images to PDF', icon: FileText },
  ],
  pdf: [
    { kind: 'merge-pdf', label: 'Merge PDFs', icon: Layers },
    { kind: 'extract-pdf', label: 'Extract Pages', icon: Scissors },
    { kind: 'pdf-to-images', label: 'PDF to Images', icon: ImageIcon },
  ],
  doc: [{ kind: 'doc-to-pdf', label: 'Convert to PDF', icon: FileText }],
}

const KIND_ICON: Record<Exclude<FileKind, 'other'>, typeof Sparkles> = {
  image: ImageIcon,
  pdf: FileText,
  doc: FileSpreadsheet,
}

interface DropShelfProps {
  files: string[]
  onClose: () => void
  onAction: (action: ShelfAction) => void
}

export function DropShelf({ files, onClose, onAction }: DropShelfProps) {
  const groups: Record<Exclude<FileKind, 'other'>, string[]> = { image: [], pdf: [], doc: [] }
  const others: string[] = []
  for (const file of files) {
    const kind = fileKind(file)
    if (kind === 'other') others.push(file)
    else groups[kind].push(file)
  }
  const kinds = (['image', 'pdf', 'doc'] as const).filter((kind) => groups[kind].length > 0)

  return (
    <section className="panel" aria-label="Dropped files">
      <div className="panel-head">
        <div>
          <div className="panel-title">
            <Upload size={15} /> Drop actions
          </div>
          <div className="panel-sub">
            {files.length} file{files.length === 1 ? '' : 's'} ready · pick an offline action · files never leave this PC
          </div>
        </div>
        <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close drop actions">
          <X size={16} />
        </button>
      </div>

      <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>
        {files.slice(0, 5).map((file) => (
          <span
            key={file}
            className="pill"
            style={{ maxWidth: 200, height: 26 }}
            title={file}
          >
            <span className="truncate" style={{ color: 'var(--ink)' }}>
              {baseName(file)}
            </span>
          </span>
        ))}
        {files.length > 5 && <span className="pill" style={{ height: 26 }}>+{files.length - 5} more</span>}
      </div>

      <div className="stack stagger">
        {kinds.map((kind) => {
          const Icon = KIND_ICON[kind]
          return (
            <div className="card row wrap" key={kind} style={{ justifyContent: 'space-between', padding: '10px 12px' }}>
              <div className="row" style={{ gap: 8 }}>
                <Icon size={16} style={{ color: 'var(--accent)' }} />
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 650 }}>
                    {groups[kind].length} {kindLabel(kind).toLowerCase()}
                    {groups[kind].length === 1 ? '' : 's'}
                  </div>
                  <div className="hint truncate" style={{ maxWidth: 300 }}>
                    {groups[kind].map((f) => baseName(f)).join(', ')}
                  </div>
                </div>
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                {ACTIONS[kind].map((action) => (
                  <button
                    key={action.kind}
                    className="pill-action"
                    onClick={() => onAction({ kind: action.kind, files: groups[kind] })}
                  >
                    <action.icon size={12} /> {action.label}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
        {others.length > 0 && (
          <div className="card">
            <div className="hint">
              No instant action for {others.map((f) => baseName(f)).join(', ')}. Use the tools panel to pick files manually.
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
