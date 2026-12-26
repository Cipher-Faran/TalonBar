import { Check, FolderPlus, Keyboard, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { pickDirectory, pickFiles } from '../lib/bridge'
import { baseName } from '../lib/format'
import type { DockEdge, Settings, Theme } from '../lib/types'
import type { FileFilter } from '../lib/bridge'

type Tone = 'ok' | 'error' | 'info'

interface SettingsPanelProps {
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
  onReindex: () => void
  reindexing: boolean
  onOpenWalkthrough: () => void
  onClose: () => void
  onToast: (text: string, tone?: Tone) => void
}

const THEMES: { id: Theme; name: string; preview: string }[] = [
  { id: 'obsidian', name: 'Obsidian Glass', preview: 'obsidian-preview' },
  { id: 'emerald', name: 'Cyber Emerald', preview: 'emerald-preview' },
  { id: 'slate', name: 'Minimal Slate', preview: 'slate-preview' },
]

const EDGES: { id: DockEdge; label: string }[] = [
  { id: 'top', label: 'Top center' },
  { id: 'left', label: 'Left edge' },
  { id: 'right', label: 'Right edge' },
]

const APP_FILTERS: FileFilter[] = [
  { name: 'Apps & shortcuts', extensions: ['exe', 'lnk', 'url', 'appref-ms', 'bat', 'cmd'] },
]

export function SettingsPanel({
  settings,
  onChange,
  onReindex,
  reindexing,
  onOpenWalkthrough,
  onClose,
  onToast,
}: SettingsPanelProps) {
  const addPinned = (name: string, path: string) => {
    if (settings.pinned.some((item) => item.path.toLowerCase() === path.toLowerCase())) {
      onToast('That item is already pinned', 'info')
      return
    }
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    onChange({ pinned: [...settings.pinned, { id, name, path }] })
    onToast(`Pinned ${name}`, 'ok')
  }

  const addFolder = async () => {
    const dir = await pickDirectory('Pin a folder')
    if (dir) addPinned(baseName(dir) || dir, dir)
  }

  const addApp = async () => {
    const picked = await pickFiles({ filters: APP_FILTERS, multiple: false, title: 'Pin an app or shortcut' })
    if (picked[0]) addPinned(baseName(picked[0]).replace(/\.(exe|lnk|url|appref-ms|bat|cmd)$/i, ''), picked[0])
  }

  const removePinned = (id: string) => {
    onChange({ pinned: settings.pinned.filter((item) => item.id !== id) })
  }

  return (
    <section className="panel scroll" aria-label="Settings">
      <div className="panel-head">
        <div>
          <div className="panel-title">
            <Keyboard size={15} /> Settings
          </div>
          <div className="panel-sub">Tune the look, dock edge, shortcuts and pinned launcher items.</div>
        </div>
        <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close settings">
          <X size={16} />
        </button>
      </div>

      <div className="stack" style={{ gap: 14 }}>
        {/* Theme */}
        <div>
          <div className="field-label">Theme</div>
          <div className="theme-grid">
            {THEMES.map((theme) => (
              <button
                key={theme.id}
                className={`theme-card ${settings.theme === theme.id ? 'on' : ''}`}
                onClick={() => onChange({ theme: theme.id })}
              >
                <span className={`theme-preview ${theme.preview}`}>
                  <i />
                  <i />
                </span>
                <span className="theme-name">
                  {settings.theme === theme.id && <Check size={12} style={{ color: 'var(--accent)' }} />}
                  {theme.name}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Dock + auto hide */}
        <div className="card stack" style={{ gap: 10 }}>
          <div className="row wrap" style={{ justifyContent: 'space-between' }}>
            <div>
              <div className="field-label" style={{ marginBottom: 4 }}>Dock edge</div>
              <div className="seg">
                {EDGES.map((edge) => (
                  <button key={edge.id} className={settings.edge === edge.id ? 'on' : ''} onClick={() => onChange({ edge: edge.id })}>
                    {edge.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="row" style={{ gap: 10 }}>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 650 }}>Auto-hide to a slim pill</div>
                <div className="hint">Collapse when you move the mouse away.</div>
              </div>
              <button
                className={`toggle ${settings.autoHide ? 'on' : ''}`}
                role="switch"
                aria-checked={settings.autoHide}
                aria-label="Auto-hide to a slim pill"
                onClick={() => onChange({ autoHide: !settings.autoHide })}
              />
            </div>
          </div>
        </div>

        {/* Shortcuts */}
        <div>
          <div className="field-label">Shortcuts</div>
          <div className="shortcut-grid" style={{ marginTop: 0 }}>
            <div className="shortcut">
              <span className="muted">Show / collapse bar</span>
              <span className="keys">
                <span className="kbd">Alt</span>
                <span className="kbd">Space</span>
              </span>
            </div>
            <div className="shortcut">
              <span className="muted">Open shortcut guide</span>
              <span className="keys">
                <span className="kbd">Ctrl</span>
                <span className="kbd">H</span>
              </span>
            </div>
          </div>
        </div>

        {/* Pinned */}
        <div>
          <div className="row wrap" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
            <div className="field-label" style={{ marginBottom: 0 }}>Pinned folders &amp; apps</div>
            <div className="row wrap" style={{ gap: 6 }}>
              <button className="btn btn-soft btn-sm" onClick={addFolder}>
                <FolderPlus size={13} /> Add folder
              </button>
              <button className="btn btn-soft btn-sm" onClick={addApp}>
                <Plus size={13} /> Add app
              </button>
              <button className="btn btn-ghost btn-sm" onClick={onReindex} disabled={reindexing} title="Rebuild the Start Menu index">
                <RefreshCw size={13} className={reindexing ? 'spin' : ''} /> Reindex
              </button>
            </div>
          </div>
          {settings.pinned.length === 0 ? (
            <div className="hint" style={{ padding: '4px 2px' }}>
              Nothing pinned yet. Pinned folders and apps appear first in launcher search, even without a Start Menu shortcut.
            </div>
          ) : (
            <div className="stack stagger" style={{ gap: 4 }}>
              {settings.pinned.map((item) => (
                <div className="item-row" key={item.id}>
                  <span className="grow">
                    <span className="name" style={{ display: 'block' }}>{item.name}</span>
                    <span className="meta" style={{ display: 'block' }}>{item.path}</span>
                  </span>
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => removePinned(item.id)} title="Remove pin">
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Guide + about */}
        <div className="row wrap" style={{ justifyContent: 'space-between' }}>
          <button className="btn btn-soft btn-sm" onClick={onOpenWalkthrough}>
            <Keyboard size={13} /> Reopen shortcut guide (Ctrl + H)
          </button>
          <span className="hint">TalonBar 0.1.0 · Tauri 2 · Rust + React · local only</span>
        </div>

      </div>
    </section>
  )
}
