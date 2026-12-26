import { Pause, Play, RotateCcw, SkipForward, Timer, X } from 'lucide-react'
import { formatClock, type Pomodoro } from '../hooks/usePomodoro'

interface PomodoroPanelProps {
  pomodoro: Pomodoro
  onClose: () => void
}

const RADIUS = 56
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

export function PomodoroPanel({ pomodoro, onClose }: PomodoroPanelProps) {
  const { phase, secondsLeft, running, completed, progress } = pomodoro
  const isBreak = phase === 'break'
  return (
    <section className="panel" aria-label="Pomodoro timer">
      <div className="panel-head">
        <div>
          <div className="panel-title">
            <Timer size={15} /> Pomodoro Timer
          </div>
          <div className="panel-sub">Focus for 25 minutes, then take a 5 minute break. The ring stays on the bar while it runs.</div>
        </div>
        <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close pomodoro">
          <X size={16} />
        </button>
      </div>

      <div className="pomodoro">
        <div className={`pomodoro-ring ${running ? 'running' : ''}`}>
          <svg viewBox="0 0 128 128" width="128" height="128" aria-hidden="true">
            <circle cx="64" cy="64" r={RADIUS} fill="none" stroke="var(--field-hover)" strokeWidth="8" />
            <circle
              cx="64"
              cy="64"
              r={RADIUS}
              fill="none"
              stroke={isBreak ? 'var(--good)' : 'var(--accent)'}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
              style={{ transition: 'stroke-dashoffset 0.5s linear' }}
            />
          </svg>
          <div>
            <div className="pomodoro-time">{formatClock(secondsLeft)}</div>
            <div className="pomodoro-phase" style={{ color: isBreak ? 'var(--good)' : 'var(--accent)' }}>
              {isBreak ? 'Break' : 'Focus'}
            </div>
          </div>
        </div>

        <div className="stack grow" style={{ gap: 10 }}>
          <div className="seg" style={{ alignSelf: 'flex-start' }}>
            <button className={!isBreak ? 'on' : ''} onClick={() => pomodoro.setPhase('focus')}>
              Focus · 25 min
            </button>
            <button className={isBreak ? 'on' : ''} onClick={() => pomodoro.setPhase('break')}>
              Break · 5 min
            </button>
          </div>

          <div className="row wrap">
            <button className="btn btn-primary" onClick={pomodoro.toggle}>
              {running ? <Pause size={14} /> : <Play size={14} />}
              {running ? 'Pause' : secondsLeft === pomodoro.total ? 'Start' : 'Resume'}
            </button>
            <button className="btn btn-soft" onClick={pomodoro.reset} title="Reset current timer">
              <RotateCcw size={14} /> Reset
            </button>
            <button className="btn btn-ghost" onClick={pomodoro.skip} title="Skip to next phase">
              <SkipForward size={14} /> Skip
            </button>
          </div>

          <div>
            <div className="hint" style={{ marginBottom: 6 }}>
              Focus sessions completed: <b style={{ color: 'var(--ink)' }}>{completed}</b>
            </div>
            <div className="session-dots" aria-hidden="true">
              {Array.from({ length: 8 }).map((_, index) => (
                <i key={index} className={index < (completed % 8 || (completed > 0 ? 8 : 0)) ? 'on' : ''} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
