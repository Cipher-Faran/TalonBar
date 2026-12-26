import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'
import { LayoutGrid, NotebookPen, Search, Settings, Timer, Zap } from 'lucide-react'
import { TelemetryPills } from './TelemetryPills'
import { api, isTauri } from '../lib/bridge'
import type { PanelId, Telemetry } from '../lib/types'

// Small sliding underline below the active shortcut (no box around the icon).
const NAV_INDICATOR_WIDTH = 16

interface BarProps {
  query: string
  onQueryChange: (value: string) => void
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  inputRef: RefObject<HTMLInputElement | null>
  telemetry: Telemetry
  panel: PanelId | null
  onTogglePanel: (panel: PanelId) => void
  pomodoroProgress: number
  pomodoroRunning: boolean
  hotkey: string
  reindexing: boolean
}

export function Bar({
  query,
  onQueryChange,
  onKeyDown,
  inputRef,
  telemetry,
  panel,
  onTogglePanel,
  pomodoroProgress,
  pomodoroRunning,
  hotkey,
  reindexing,
}: BarProps) {
  const ringRadius = 13
  const ringCircumference = 2 * Math.PI * ringRadius
  const navRef = useRef<HTMLElement>(null)
  const [indicator, setIndicator] = useState({ left: 0, width: NAV_INDICATOR_WIDTH, visible: false })

  // Sliding highlight that moves between the shortcut icons.
  useEffect(() => {
    const nav = navRef.current
    if (!nav) return
    let raf = 0
    const update = () => {
      window.cancelAnimationFrame(raf)
      raf = window.requestAnimationFrame(() => {
        const btn = nav.querySelector<HTMLButtonElement>('button.active')
        if (!btn) {
          setIndicator((prev) => ({ ...prev, visible: false }))
          return
        }
        const navRect = nav.getBoundingClientRect()
        const rect = btn.getBoundingClientRect()
        setIndicator({
          left: rect.left - navRect.left + rect.width / 2 - NAV_INDICATOR_WIDTH / 2,
          width: NAV_INDICATOR_WIDTH,
          visible: true,
        })
      })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(nav)
    return () => {
      observer.disconnect()
      window.cancelAnimationFrame(raf)
    }
  }, [panel])

  const startDrag = (event: MouseEvent<HTMLElement>) => {
    if (!isTauri || event.button !== 0) return
    const target = event.target as HTMLElement | null
    if (target?.closest('button, input, textarea, select, a, label')) return
    api.startBarDrag().catch(() => {})
  }

  return (
    <header className="bar" onMouseDown={startDrag}>
      <div className="brand" aria-hidden="true">
        T
      </div>
      <span className="brand-name">TalonBar</span>

      <label className="search">
        <Search size={15} />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Search apps…"
          title="Search apps and folders. Type > for commands, = for the calculator"
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          aria-label="Search apps, folders and commands"
        />
        {query ? <span className="kbd">Esc</span> : <span className="kbd">{hotkey}</span>}
      </label>

      <TelemetryPills telemetry={telemetry} />

      <nav ref={navRef} className="bar-actions" aria-label="Quick tools">
        <span
          className="nav-indicator"
          style={{
            width: indicator.width,
            transform: `translateX(${indicator.left}px)`,
            opacity: indicator.visible ? 1 : 0,
          }}
          aria-hidden="true"
        />
        <button
          className={`icon-btn ${panel === 'tools' ? 'active' : ''}`}
          onClick={() => onTogglePanel('tools')}
          title="Quick tools"
          aria-label="Quick tools"
        >
          <LayoutGrid size={17} />
        </button>
        <button
          className={`icon-btn ${panel === 'macros' ? 'active' : ''}`}
          onClick={() => onTogglePanel('macros')}
          title="Workspace macros"
          aria-label="Workspace macros"
        >
          <Zap size={17} />
        </button>
        <button
          className={`icon-btn ${panel === 'scratchpad' ? 'active' : ''}`}
          onClick={() => onTogglePanel('scratchpad')}
          title="Scratchpad"
          aria-label="Scratchpad"
        >
          <NotebookPen size={17} />
        </button>
        <button
          className={`icon-btn ${panel === 'pomodoro' ? 'active' : ''}`}
          onClick={() => onTogglePanel('pomodoro')}
          title="Pomodoro focus timer"
          aria-label="Pomodoro focus timer"
        >
          <svg className="pomo-ring" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
            <circle cx="16" cy="16" r={ringRadius} fill="none" stroke="var(--border)" strokeWidth="2" />
            {pomodoroProgress > 0 && (
              <circle
                cx="16"
                cy="16"
                r={ringRadius}
                fill="none"
                stroke={pomodoroRunning ? 'var(--accent)' : 'var(--muted)'}
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringCircumference * (1 - pomodoroProgress)}
                style={{ transition: 'stroke-dashoffset 0.4s linear' }}
              />
            )}
          </svg>
          <Timer size={17} />
        </button>
        <button
          className={`icon-btn ${panel === 'settings' ? 'active' : ''}`}
          onClick={() => onTogglePanel('settings')}
          title={reindexing ? 'Reindexing launcher…' : 'Settings'}
          aria-label="Settings"
        >
          <Settings size={17} className={reindexing ? 'spin' : ''} />
        </button>
      </nav>
    </header>
  )
}
