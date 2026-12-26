import { useEffect, useRef, useState } from 'react'
import { Check, Eraser, Loader2, NotebookPen, X } from 'lucide-react'
import { api } from '../lib/bridge'
import { errorMessage } from '../lib/errors'

type Tone = 'ok' | 'error' | 'info'

interface ScratchpadPanelProps {
  onClose: () => void
  onToast: (text: string, tone?: Tone) => void
}

export function ScratchpadPanel({ onClose, onToast }: ScratchpadPanelProps) {
  const [text, setText] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const lastSaved = useRef<string | null>(null)

  useEffect(() => {
    let alive = true
    api
      .loadScratchpad()
      .then((value) => {
        if (!alive) return
        lastSaved.current = value
        setText(value)
        setLoaded(true)
      })
      .catch((err) => {
        if (!alive) return
        setLoaded(true)
        onToast(errorMessage(err), 'error')
      })
    return () => {
      alive = false
    }
  }, [onToast])

  // Debounced auto-save to the local app data file.
  useEffect(() => {
    if (!loaded || lastSaved.current === text) return
    setSaving(true)
    const id = window.setTimeout(async () => {
      try {
        await api.saveScratchpad(text)
        lastSaved.current = text
        setSavedAt(new Date())
      } catch (err) {
        onToast(errorMessage(err), 'error')
      } finally {
        setSaving(false)
      }
    }, 650)
    return () => window.clearTimeout(id)
  }, [text, loaded, onToast])

  const words = text.trim() ? text.trim().split(/\s+/).length : 0

  return (
    <section className="panel" aria-label="Scratchpad">
      <div className="panel-head">
        <div>
          <div className="panel-title">
            <NotebookPen size={15} /> Scratchpad
          </div>
          <div className="panel-sub">Quick notes that save themselves to this PC. No account, no cloud.</div>
        </div>
        <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close scratchpad">
          <X size={16} />
        </button>
      </div>

      <div className="stack" style={{ gap: 8 }}>
        <textarea
          className="textarea"
          style={{ minHeight: 170 }}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Write a note, a snippet, a phone number… everything here is auto-saved."
          spellCheck={false}
        />
        <div className="row">
          <button className="btn btn-ghost btn-sm" onClick={() => setText('')} disabled={!text}>
            <Eraser size={13} /> Clear
          </button>
          <span className="grow" />
          <span className="hint num">
            {words} word{words === 1 ? '' : 's'} · {text.length} chars
          </span>
          <span className="hint row" style={{ gap: 4 }}>
            {saving ? (
              <>
                <Loader2 size={12} className="spin" /> Saving…
              </>
            ) : (
              <>
                <Check size={12} style={{ color: 'var(--good)' }} />
                {savedAt ? `Saved ${savedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Saved'}
              </>
            )}
          </span>
        </div>
      </div>
    </section>
  )
}
