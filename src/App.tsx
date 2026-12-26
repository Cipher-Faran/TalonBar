import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { AlertTriangle, CheckCircle2, Info, Upload } from 'lucide-react'
import { Bar } from './components/Bar'
import { DropShelf, type ShelfAction } from './components/DropShelf'
import { CalcView, CommandView, SearchResults } from './components/SearchViews'
import { Walkthrough } from './components/Walkthrough'
import { usePomodoro } from './hooks/usePomodoro'
import { api, copyText, isTauri, onEvent } from './lib/bridge'
import { evaluateExpression, formatNumber } from './lib/calc'
import { errorMessage } from './lib/errors'
import {
  DEFAULT_SETTINGS,
  type CommandCard,
  type LauncherItem,
  type MacroDraft,
  type PanelId,
  type Seeds,
  type Settings,
  type Telemetry,
} from './lib/types'
import { BgRemoverPanel } from './panels/BgRemoverPanel'
import { ConverterPanel } from './panels/ConverterPanel'
import { MacrosPanel } from './panels/MacrosPanel'
import { PdfStudioPanel } from './panels/PdfStudioPanel'
import { PomodoroPanel } from './panels/PomodoroPanel'
import { ScratchpadPanel } from './panels/ScratchpadPanel'
import { SettingsPanel } from './panels/SettingsPanel'
import { ToolsPanel } from './panels/ToolsPanel'

type Tone = 'ok' | 'error' | 'info'
type ToastState = { id: number; text: string; tone: Tone }
type QueryMode = 'empty' | 'command' | 'calc' | 'launcher'

const INITIAL_TELEMETRY: Telemetry = { cpu: 0, ramUsedMb: 0, ramTotalMb: 0, downKbps: 0, upKbps: 0 }
const PEEK_HEIGHT = 14
const WALKTHROUGH_HEIGHT = 660

export function App() {
  const inputRef = useRef<HTMLInputElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const collapseTimer = useRef<number | null>(null)

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [query, setQuery] = useState('')
  const [panel, setPanel] = useState<PanelId | null>(isTauri ? null : 'tools')
  const [expanded, setExpanded] = useState(true)
  const [results, setResults] = useState<LauncherItem[]>([])
  const [resultsLoading, setResultsLoading] = useState(false)
  const [selected, setSelected] = useState(0)
  const [telemetry, setTelemetry] = useState<Telemetry>(INITIAL_TELEMETRY)
  const [macroDraft, setMacroDraft] = useState<MacroDraft | null>(null)
  const [shelfFiles, setShelfFiles] = useState<string[]>([])
  const [shelfOpen, setShelfOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [walkthrough, setWalkthrough] = useState(false)
  const [isFirstRun, setIsFirstRun] = useState(false)
  const [seeds, setSeeds] = useState<Seeds>({})
  const [cmdBusy, setCmdBusy] = useState(false)
  const [cmdCard, setCmdCard] = useState<CommandCard | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [reindexing, setReindexing] = useState(false)
  const [washKey, setWashKey] = useState(0)
  const themeRef = useRef(settings.theme)
  const scheduleCollapseRef = useRef<() => void>(() => {})
  const liveRef = useRef({ panel, shelfOpen, walkthrough, autoHide: true, expanded: true })
  liveRef.current = { panel, shelfOpen, walkthrough, autoHide: settings.autoHide, expanded }
  const pomodoro = usePomodoro()

  const showToast = useCallback((text: string, tone: Tone = 'info') => {
    setToast({ id: Date.now() + Math.random(), text, tone })
  }, [])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), 2800)
    return () => window.clearTimeout(id)
  }, [toast])

  const copy = useCallback(
    async (text: string, label = 'Copied') => {
      const ok = await copyText(text)
      showToast(ok ? label : 'Copy failed', ok ? 'ok' : 'error')
    },
    [showToast],
  )

  /* --------------------------------------------------------------- */
  /* Settings, theme, telemetry                                      */
  /* --------------------------------------------------------------- */

  useEffect(() => {
    let alive = true
    api
      .loadSettings()
      .then((loaded) => {
        if (!alive) return
        const merged: Settings = { ...DEFAULT_SETTINGS, ...loaded }
        setSettings(merged)
        if (isTauri) {
          if (!merged.onboarded) {
            setIsFirstRun(true)
            setWalkthrough(true)
          } else {
            setExpanded(false)
          }
          api.applyEdge(merged.edge).catch(() => {})
        }
      })
      .catch((error) => showToast(errorMessage(error), 'error'))
    return () => {
      alive = false
    }
  }, [showToast])

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
    // A short radial wash plays only when the user switches theme.
    if (themeRef.current !== settings.theme) {
      themeRef.current = settings.theme
      setWashKey((key) => key + 1)
    }
  }, [settings.theme])

  useEffect(() => onEvent<Telemetry>('talon://telemetry', setTelemetry), [])

  const updateSettings = (patch: Partial<Settings>) => {
    const next: Settings = { ...settings, ...patch }
    setSettings(next)
    api.saveSettings(next).catch((error) => showToast(errorMessage(error), 'error'))
    if (patch.edge !== undefined && patch.edge !== settings.edge) {
      api.applyEdge(next.edge).catch((error) => showToast(errorMessage(error), 'error'))
    }
  }

  /* --------------------------------------------------------------- */
  /* Drag & drop, tray, window state                                 */
  /* --------------------------------------------------------------- */

  const handleDropped = useCallback((paths: string[]) => {
    setDragging(false)
    if (paths.length === 0) return
    setShelfFiles(paths)
    setShelfOpen(true)
    setPanel(null)
    setMacroDraft(null)
    setQuery('')
    setCmdCard(null)
    setExpanded(true)
  }, [])

  const openPanel = useCallback((id: PanelId, seed?: Seeds) => {
    setPanel(id)
    setQuery('')
    setCmdCard(null)
    setShelfOpen(false)
    setExpanded(true)
    setSeeds({
      converter: id === 'converter' ? seed?.converter : undefined,
      pdf: id === 'pdf' ? seed?.pdf : undefined,
      bg: id === 'bg' ? seed?.bg : undefined,
    })
  }, [])

  useEffect(() => {
    const offs = [
      onEvent<string[]>('talon://files-dropped', (paths) => {
        if (Array.isArray(paths)) handleDropped(paths)
      }),
      onEvent('talon://drag-enter', () => setDragging(true)),
      onEvent('talon://drag-leave', () => setDragging(false)),
      onEvent<{ expanded: boolean }>('talon://bar-state', (state) => {
        setExpanded(state.expanded)
        if (state.expanded) {
          setPanel(null)
          setMacroDraft(null)
          setShelfOpen(false)
          window.setTimeout(() => inputRef.current?.focus(), 80)
        } else {
          setQuery('')
          setCmdCard(null)
          inputRef.current?.blur()
        }
      }),
      onEvent<string>('talon://tray', (action) => {
        if (action === 'quick-tools') openPanel('tools')
        else if (action === 'settings') openPanel('settings')
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [handleDropped, openPanel])

  // Keep the native window exactly as tall as the React shell.
  useEffect(() => {
    if (!isTauri) return
    const el = shellRef.current
    if (!el) return
    let raf = 0
    const sync = () => {
      window.cancelAnimationFrame(raf)
      raf = window.requestAnimationFrame(() => {
        let height: number
        if (walkthrough) height = WALKTHROUGH_HEIGHT
        else if (!expanded) height = PEEK_HEIGHT
        else height = Math.max(66, Math.ceil(el.getBoundingClientRect().height + 18))
        api.setBarSize(height).catch(() => {})
      })
    }
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    sync()
    return () => {
      observer.disconnect()
      window.cancelAnimationFrame(raf)
    }
  }, [expanded, walkthrough])

  // Global Ctrl+H opens the guide at any time (Esc closes it).
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'h') {
        event.preventDefault()
        setWalkthrough((open) => !open)
      } else if (event.key === 'Escape' && walkthrough) {
        setWalkthrough(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [walkthrough])

  /* --------------------------------------------------------------- */
  /* Auto-hide / edge peek                                           */
  /* --------------------------------------------------------------- */

  const cancelCollapse = () => {
    if (collapseTimer.current != null) {
      window.clearTimeout(collapseTimer.current)
      collapseTimer.current = null
    }
  }

  const scheduleCollapse = () => {
    const live = liveRef.current
    if (!isTauri || !live.autoHide || live.walkthrough || !live.expanded) return
    if (collapseTimer.current != null) window.clearTimeout(collapseTimer.current)
    collapseTimer.current = window.setTimeout(() => {
      const now = liveRef.current
      const active = document.activeElement
      const typing = active instanceof HTMLElement && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')
      if (!typing && now.panel === null && !now.shelfOpen && now.expanded && now.autoHide && !now.walkthrough) {
        setExpanded(false)
        setQuery('')
        setCmdCard(null)
      }
      collapseTimer.current = null
    }, 900)
  }
  scheduleCollapseRef.current = scheduleCollapse

  // Rust watches the real cursor position, so auto-hide still works if the
  // webview misses its own mouse-leave event (for example after a drag).
  useEffect(() => {
    if (!isTauri) return
    return onEvent('talon://pointer-left', () => scheduleCollapseRef.current())
  }, [])

  /* --------------------------------------------------------------- */
  /* Search, commands, calculator                                    */
  /* --------------------------------------------------------------- */

  const trimmed = query.trim()
  const mode: QueryMode = trimmed.startsWith('>')
    ? 'command'
    : trimmed.startsWith('=')
      ? 'calc'
      : trimmed
        ? 'launcher'
        : 'empty'

  useEffect(() => {
    if (mode !== 'launcher') {
      setResults([])
      setResultsLoading(false)
      return
    }
    let alive = true
    setResultsLoading(true)
    const id = window.setTimeout(async () => {
      try {
        const found = await api.searchLauncher(trimmed, 8)
        if (!alive) return
        setResults(found)
        setSelected(0)
      } catch {
        if (alive) setResults([])
      } finally {
        if (alive) setResultsLoading(false)
      }
    }, 80)
    return () => {
      alive = false
      window.clearTimeout(id)
    }
  }, [trimmed, mode])

  const calcResult = useMemo(() => (mode === 'calc' ? evaluateExpression(query) : null), [mode, query])

  const runCommand = useCallback(
    async (raw: string) => {
      const body = raw.trim().replace(/^>/, '').trim()
      const [cmdRaw, ...rest] = body.split(/\s+/)
      const cmd = (cmdRaw ?? '').toLowerCase()
      const arg = rest.join(' ').trim()
      if (!cmd) {
        setCmdCard({ title: 'Commands', lines: [{ label: 'Tip', value: 'Type a command after >, e.g. >ip or >port 3000' }] })
        return
      }
      setCmdBusy(true)
      setCmdCard(null)
      try {
        if (cmd === 'ip') {
          const info = await api.getIpInfo()
          setCmdCard({
            title: 'IP address',
            lines: [
              { label: 'Local', value: info.local || 'Unavailable', mono: true },
              { label: 'Public', value: info.public ?? (info.error ? `Unavailable (${info.error})` : 'Unavailable'), mono: true },
            ],
            copy: info.public ?? info.local,
          })
        } else if (cmd === 'port') {
          const port = Number(arg)
          if (!Number.isInteger(port) || port < 1 || port > 65535) {
            throw new Error('Usage: >port <number> — for example >port 3000')
          }
          const info = await api.checkPort(port)
          setCmdCard({
            title: `Port ${info.port} is in use`,
            lines: [
              { label: 'Process', value: info.process || 'Unknown' },
              { label: 'PID', value: String(info.pid), mono: true },
            ],
            pid: info.pid,
            canKill: true,
          })
        } else if (cmd === 'kill') {
          if (!arg) throw new Error('Usage: >kill <process> — for example >kill chrome')
          const killed = await api.killProcess(arg)
          setCmdCard({
            title: `Terminated ${killed.length} process${killed.length === 1 ? '' : 'es'}`,
            lines: [{ label: 'Processes', value: killed.join(', ') }],
            tone: 'ok',
          })
          showToast(`Killed ${killed.join(', ')}`, 'ok')
        } else if (cmd === 'lock' || cmd === 'sleep' || cmd === 'empty-bin') {
          await api.systemAction(cmd)
          const title = cmd === 'lock' ? 'Session locked' : cmd === 'sleep' ? 'Sleep requested' : 'Recycle Bin emptied'
          setCmdCard({ title, lines: [{ label: 'Action', value: `>${cmd} done` }], tone: 'ok' })
          showToast(title, 'ok')
        } else {
          throw new Error(`Unknown command ">${cmd}". Try >ip, >port, >kill, >lock, >sleep or >empty-bin.`)
        }
      } catch (error) {
        setCmdCard({ title: 'Command failed', lines: [{ label: 'Details', value: errorMessage(error) }], tone: 'error' })
      } finally {
        setCmdBusy(false)
      }
    },
    [showToast],
  )

  const killFromCard = async (pid: number) => {
    setCmdBusy(true)
    try {
      await api.killPid(pid)
      setCmdCard({
        title: 'Process terminated',
        lines: [{ label: 'PID', value: String(pid), mono: true }],
        tone: 'ok',
      })
      showToast(`Terminated PID ${pid}`, 'ok')
    } catch (error) {
      setCmdCard({ title: 'Command failed', lines: [{ label: 'Details', value: errorMessage(error) }], tone: 'error' })
    } finally {
      setCmdBusy(false)
    }
  }

  const openLauncherItem = useCallback(
    async (item: LauncherItem) => {
      try {
        await api.openTarget(item.path)
        showToast(`Opening ${item.name}`, 'ok')
        setQuery('')
        setResults([])
        inputRef.current?.blur()
      } catch (error) {
        showToast(errorMessage(error), 'error')
      }
    },
    [showToast],
  )

  const onQueryChange = (value: string) => {
    setQuery(value)
    setCmdCard(null)
    setSelected(0)
    if (value.trim() && shelfOpen) setShelfOpen(false)
  }

  const pickCommand = (usage: string) => {
    setQuery(usage)
    setCmdCard(null)
    inputRef.current?.focus()
    if (!usage.endsWith(' ')) void runCommand(usage)
  }

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      if (mode === 'launcher' && results.length > 0) {
        event.preventDefault()
        setSelected((index) => (index + 1) % results.length)
      }
    } else if (event.key === 'ArrowUp') {
      if (mode === 'launcher' && results.length > 0) {
        event.preventDefault()
        setSelected((index) => (index - 1 + results.length) % results.length)
      }
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (mode === 'command') {
        void runCommand(query)
      } else if (mode === 'calc' && calcResult?.ok) {
        void copy(formatNumber(calcResult.value), 'Result copied')
      } else if (mode === 'launcher' && results[selected]) {
        void openLauncherItem(results[selected])
      }
    } else if (event.key === 'Escape') {
      if (query) {
        setQuery('')
        setCmdCard(null)
      } else if (panel) {
        if (panel === 'macros') setMacroDraft(null)
        setPanel(null)
      } else {
        inputRef.current?.blur()
        if (isTauri) setExpanded(false)
      }
    }
  }

  /* --------------------------------------------------------------- */
  /* Panels, shelf, onboarding                                       */
  /* --------------------------------------------------------------- */

  const togglePanel = (id: PanelId) => {
    if (panel === id) {
      if (id === 'macros') setMacroDraft(null)
      setPanel(null)
    } else openPanel(id)
  }

  const handleShelfAction = (action: ShelfAction) => {
    switch (action.kind) {
      case 'convert-images':
        openPanel('converter', { converter: { mode: 'image', files: action.files } })
        break
      case 'remove-bg':
        openPanel('bg', { bg: { file: action.files[0] } })
        break
      case 'images-to-pdf':
        openPanel('converter', { converter: { mode: 'img2pdf', files: action.files } })
        break
      case 'merge-pdf':
        openPanel('pdf', { pdf: { tab: 'merge', files: action.files } })
        break
      case 'extract-pdf':
        openPanel('pdf', { pdf: { tab: 'extract', files: [action.files[0]] } })
        break
      case 'pdf-to-images':
        openPanel('converter', { converter: { mode: 'pdf2img', files: [action.files[0]] } })
        break
      case 'doc-to-pdf':
        openPanel('converter', { converter: { mode: 'docs', files: action.files } })
        break
    }
  }

  const finishWalkthrough = () => {
    setWalkthrough(false)
    if (!settings.onboarded) updateSettings({ onboarded: true })
  }

  const reindex = async () => {
    setReindexing(true)
    try {
      const count = await api.reindexLauncher()
      showToast(`Indexed ${count} app${count === 1 ? '' : 's'} & folders`, 'ok')
    } catch (error) {
      showToast(errorMessage(error), 'error')
    } finally {
      setReindexing(false)
    }
  }

  /* --------------------------------------------------------------- */
  /* Demo-only HTML5 drag & drop (real app uses Tauri native drops)  */
  /* --------------------------------------------------------------- */

  const onDemoDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (isTauri) return
    event.preventDefault()
    setDragging(true)
  }

  const onDemoDrop = (event: DragEvent<HTMLDivElement>) => {
    if (isTauri) return
    event.preventDefault()
    const names = Array.from(event.dataTransfer.files).map((file) => file.name)
    if (names.length > 0) handleDropped(names.map((name) => `C:\\Users\\you\\Downloads\\${name}`))
    else setDragging(false)
  }

  /* --------------------------------------------------------------- */
  /* Render                                                          */
  /* --------------------------------------------------------------- */

  const viewKey = mode !== 'empty' ? `search-${mode}` : shelfOpen ? 'shelf' : panel ? `panel-${panel}` : 'none'

  return (
    <div
      className="stage"
      onMouseEnter={() => {
        cancelCollapse()
        if (!expanded) setExpanded(true)
      }}
      onMouseLeave={scheduleCollapse}
      onDragOver={onDemoDragOver}
      onDragLeave={() => !isTauri && setDragging(false)}
      onDrop={onDemoDrop}
    >
      <div className="ambient" aria-hidden="true">
        <i />
        <i />
      </div>

      <div ref={shellRef} className={`shell ${expanded ? '' : 'peek'}`}>
        {expanded ? (
          <>
            <Bar
              query={query}
              onQueryChange={onQueryChange}
              onKeyDown={onInputKeyDown}
              inputRef={inputRef}
              telemetry={telemetry}
              panel={panel}
              onTogglePanel={togglePanel}
              pomodoroProgress={pomodoro.progress}
              pomodoroRunning={pomodoro.running}
              hotkey={settings.hotkey}
              reindexing={reindexing}
            />

            {viewKey !== 'none' && (
              <div className="view" key={viewKey}>
                {mode === 'command' ? (
                  <section className="panel" aria-label="Command results">
                    <CommandView
                      query={query}
                      busy={cmdBusy}
                      card={cmdCard}
                      onPick={pickCommand}
                      onKill={killFromCmdKill(killFromCard)}
                      onCopy={(text) => void copy(text)}
                    />
                  </section>
                ) : mode === 'calc' && calcResult ? (
                  <section className="panel" aria-label="Calculator">
                    <CalcView query={query} result={calcResult} onCopy={(text) => void copy(text, 'Result copied')} />
                  </section>
                ) : mode === 'launcher' ? (
                  <section className="panel" aria-label="Search results">
                    <SearchResults
                      results={results}
                      selected={selected}
                      loading={resultsLoading}
                      onHover={setSelected}
                      onOpen={(item) => void openLauncherItem(item)}
                    />
                  </section>
                ) : shelfOpen ? (
                  <DropShelf files={shelfFiles} onClose={() => setShelfOpen(false)} onAction={handleShelfAction} />
                ) : panel === 'tools' ? (
                  <ToolsPanel
                    onOpen={openPanel}
                    onOpenWalkthrough={() => setWalkthrough(true)}
                    onClose={() => setPanel(null)}
                    onToast={showToast}
                  />
                ) : panel === 'converter' ? (
                  <ConverterPanel seed={seeds.converter} onClose={() => setPanel(null)} onToast={showToast} />
                ) : panel === 'pdf' ? (
                  <PdfStudioPanel seed={seeds.pdf} onClose={() => setPanel(null)} onToast={showToast} />
                ) : panel === 'bg' ? (
                  <BgRemoverPanel seed={seeds.bg} onClose={() => setPanel(null)} onToast={showToast} />
                ) : panel === 'macros' ? (
                  <MacrosPanel
                    draft={macroDraft}
                    onDraftChange={setMacroDraft}
                    onClose={() => {
                      setMacroDraft(null)
                      setPanel(null)
                    }}
                    onToast={showToast}
                  />
                ) : panel === 'scratchpad' ? (
                  <ScratchpadPanel onClose={() => setPanel(null)} onToast={showToast} />
                ) : panel === 'pomodoro' ? (
                  <PomodoroPanel pomodoro={pomodoro} onClose={() => setPanel(null)} />
                ) : panel === 'settings' ? (
                  <SettingsPanel
                    settings={settings}
                    onChange={updateSettings}
                    onReindex={reindex}
                    reindexing={reindexing}
                    onOpenWalkthrough={() => setWalkthrough(true)}
                    onClose={() => setPanel(null)}
                    onToast={showToast}
                  />
                ) : null}
              </div>
            )}
          </>
        ) : (
          <button
            className="peek-handle"
            aria-label="Expand TalonBar"
            title="Hover or press Alt + Space to expand"
            onClick={() => setExpanded(true)}
          />
        )}
      </div>

      {dragging && (
        <div className="drag-overlay">
          <div className="drag-card">
            <Upload size={26} />
            <span>Drop files for instant actions</span>
          </div>
        </div>
      )}

      {walkthrough && <Walkthrough isFirstRun={isFirstRun} onFinish={finishWalkthrough} />}

      {washKey > 0 && <div className="theme-wash" key={washKey} aria-hidden="true" />}

      {toast && (
        <div className={`toast ${toast.tone}`} key={toast.id} role="status">
          {toast.tone === 'ok' ? <CheckCircle2 size={14} /> : toast.tone === 'error' ? <AlertTriangle size={14} /> : <Info size={14} />}
          <span className="truncate">{toast.text}</span>
        </div>
      )}
    </div>
  )
}

function killFromCmdKill(handler: (pid: number) => void) {
  return (pid: number) => void handler(pid)
}
