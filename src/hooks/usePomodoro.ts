import { useCallback, useEffect, useMemo, useState } from 'react'

export type PomodoroPhase = 'focus' | 'break'

export const DURATIONS: Record<PomodoroPhase, number> = {
  focus: 25 * 60,
  break: 5 * 60,
}

export interface Pomodoro {
  phase: PomodoroPhase
  secondsLeft: number
  total: number
  running: boolean
  completed: number
  progress: number
  toggle: () => void
  reset: () => void
  skip: () => void
  setPhase: (phase: PomodoroPhase) => void
}

/** Timer state lives in App so it keeps running while other panels are open. */
export function usePomodoro(): Pomodoro {
  const [phase, setPhaseState] = useState<PomodoroPhase>('focus')
  const [secondsLeft, setSecondsLeft] = useState(DURATIONS.focus)
  const [running, setRunning] = useState(false)
  const [completed, setCompleted] = useState(0)

  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev > 1) return prev - 1
        // Phase finished: flip mode and stop for a conscious restart.
        setPhaseState((current) => {
          const next: PomodoroPhase = current === 'focus' ? 'break' : 'focus'
          if (current === 'focus') setCompleted((c) => c + 1)
          window.setTimeout(() => setSecondsLeft(DURATIONS[next]), 0)
          return next
        })
        setRunning(false)
        return 0
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [running])

  const total = DURATIONS[phase]
  const progress = Math.min(1, Math.max(0, 1 - secondsLeft / total))

  const setPhase = useCallback((next: PomodoroPhase) => {
    setPhaseState(next)
    setSecondsLeft(DURATIONS[next])
    setRunning(false)
  }, [])

  const toggle = useCallback(() => setRunning((r) => !r), [])

  const reset = useCallback(() => {
    setRunning(false)
    setSecondsLeft(DURATIONS[phase])
  }, [phase])

  const skip = useCallback(() => {
    setPhaseState((current) => {
      const next: PomodoroPhase = current === 'focus' ? 'break' : 'focus'
      if (current === 'focus') setCompleted((c) => c + 1)
      setSecondsLeft(DURATIONS[next])
      return next
    })
    setRunning(false)
  }, [])

  return useMemo(
    () => ({ phase, secondsLeft, total, running, completed, progress, toggle, reset, skip, setPhase }),
    [phase, secondsLeft, total, running, completed, progress, toggle, reset, skip, setPhase],
  )
}

export function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}
