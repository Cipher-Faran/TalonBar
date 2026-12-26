import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Clipboard,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { PathInput } from '../components/PathInput'
import { api, copyText, onEvent, pickFiles, type FileFilter } from '../lib/bridge'
import { errorMessage } from '../lib/errors'
import { baseName, dirName, fileKind, formatBytes } from '../lib/format'
import type { BgResult, ModelProgress, ModelStatus, Seeds } from '../lib/types'

const IMAGE_FILTERS: FileFilter[] = [
  { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'jfif', 'jpe', 'jif', 'webp', 'bmp', 'ico', 'gif', 'tif', 'tiff'] },
]

type Tone = 'ok' | 'error' | 'info'

interface BgRemoverPanelProps {
  seed?: Seeds['bg']
  onClose: () => void
  onToast: (text: string, tone?: Tone) => void
}

export function BgRemoverPanel({ seed, onClose, onToast }: BgRemoverPanelProps) {
  const [status, setStatus] = useState<ModelStatus | null>(null)
  const [progress, setProgress] = useState<ModelProgress | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [input, setInput] = useState(seed?.file ?? '')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<BgResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .bgModelStatus()
      .then(setStatus)
      .catch((err) => setError(errorMessage(err)))
  }, [])

  useEffect(() => onEvent<ModelProgress>('talon://model-progress', setProgress), [])

  useEffect(() => {
    if (!seed?.file) return
    setInput(seed.file)
    setResult(null)
    setError(null)
  }, [seed])

  const downloadModel = async () => {
    setDownloading(true)
    setError(null)
    setProgress({ downloaded: 0, total: 0, percent: 0 })
    try {
      const next = await api.downloadBgModel()
      setStatus(next)
      onToast('Background remover is set up', 'ok')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setDownloading(false)
      setProgress(null)
    }
  }

  const pickImage = async () => {
    const picked = await pickFiles({ filters: IMAGE_FILTERS, multiple: false, title: 'Choose an image' })
    if (picked[0]) {
      setInput(picked[0])
      setResult(null)
      setError(null)
    }
  }

  const addPath = (path: string) => {
    if (fileKind(path) !== 'image') {
      onToast('Pick an image file (PNG, JPG, JFIF, WEBP, BMP, GIF, TIFF or ICO)', 'error')
      return
    }
    setInput(path)
    setResult(null)
    setError(null)
  }

  const run = async () => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      if (!input) throw new Error('Choose an image first')
      if (!status?.ready) throw new Error('The bundled background model is not ready. Restart TalonBar and try again.')
      const res = await api.removeBackground(input, null)
      setResult(res)
      onToast(`Background removed in ${(res.ms / 1000).toFixed(1)}s`, 'ok')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const copyImage = async () => {
    if (!result) return
    try {
      await api.copyImageToClipboard(result.output)
      onToast('Image copied to clipboard', 'ok')
    } catch (err) {
      onToast(errorMessage(err), 'error')
    }
  }

  const copyPath = async () => {
    if (!result) return
    const ok = await copyText(result.output)
    onToast(ok ? 'Output path copied' : 'Copy failed', ok ? 'ok' : 'error')
  }

  return (
    <section className="panel" aria-label="Background remover">
      <div className="panel-head">
        <div>
          <div className="panel-title">
            <Sparkles size={15} /> Offline Background Remover
          </div>
          <div className="panel-sub">
            Removes the background on this PC. Output is a transparent PNG.
          </div>
        </div>
        <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close background remover">
          <X size={16} />
        </button>
      </div>

      <div className="stack" style={{ gap: 10 }}>
        {/* Only show a notice when setup files are missing. */}
        {status && !status.ready && (
          <div className="card warn">
            <div className="stack" style={{ gap: 8 }}>
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <Download size={15} style={{ color: 'var(--warn)', flex: 'none', marginTop: 2 }} />
                <div className="grow">
                  <div style={{ fontSize: 12.5, fontWeight: 650 }}>Background remover needs a one-time setup</div>
                  <div className="hint">
                    TalonBar copies its background remover files on first run.
                    If they are missing, fetch them once from GitHub (about 4.4 MB).
                  </div>
                </div>
              </div>
              {downloading && (
                <div className="stack" style={{ gap: 5 }}>
                  <div className="prog">
                    <i style={{ width: `${Math.max(2, progress?.percent ?? 0)}%` }} />
                  </div>
                  <div className="hint num">
                    {progress && progress.total > 0
                      ? `${formatBytes(progress.downloaded)} of ${formatBytes(progress.total)} · ${progress.percent.toFixed(0)}%`
                      : 'Connecting to GitHub…'}
                  </div>
                </div>
              )}
              <div>
                <button className="btn btn-primary" onClick={downloadModel} disabled={downloading}>
                  {downloading ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                  {downloading ? 'Downloading…' : 'Fetch (4.4 MB)'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Image selection */}
        <div className="row wrap">
          <button className="btn btn-soft" onClick={pickImage}>
            <FolderOpen size={14} /> Choose image
          </button>
          <span className="hint">or drop an image on TalonBar</span>
        </div>

        {input && (
          <div className="item-row">
            <ImageIcon size={15} />
            <span className="grow">
              <span className="name" style={{ display: 'block' }}>{baseName(input)}</span>
              <span className="meta" style={{ display: 'block' }}>{input}</span>
            </span>
            <button
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => {
                setInput('')
                setResult(null)
              }}
              title="Remove"
            >
              <Trash2 size={13} />
            </button>
          </div>
        )}

        <PathInput placeholder="Paste an image path and press Enter" onAdd={addPath} />

        <div className="row">
          <button className="btn btn-primary" onClick={run} disabled={busy || !input || !status?.ready}>
            {busy ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
            {busy ? 'Removing background…' : 'Remove background'}
          </button>
          <span className="hint">Transparent PNG · nothing is uploaded</span>
        </div>

        {error && (
          <div className="card error row" style={{ alignItems: 'flex-start' }}>
            <AlertTriangle size={15} style={{ color: 'var(--bad)', flex: 'none', marginTop: 1 }} />
            <span className="error-text">{error}</span>
          </div>
        )}

        {result && (
          <div className="stack" style={{ gap: 8 }}>
            <div className="checker">
              <img src={result.preview} alt="Background removed result" />
            </div>
            <div className="row wrap">
              <button className="btn btn-primary" onClick={copyImage}>
                <Clipboard size={14} /> Copy Image
              </button>
              <button className="btn btn-soft" onClick={() => api.openTarget(dirName(result.output)).catch((e) => onToast(errorMessage(e), 'error'))}>
                <FolderOpen size={14} /> Show in folder
              </button>
              <button className="btn btn-ghost" onClick={copyPath}>
                Copy path
              </button>
              <span className="hint num">{(result.ms / 1000).toFixed(1)}s</span>
            </div>
            <div className="card">
              <div className="kv">
                <span className="k">Saved to</span>
                <span className="v mono">{result.output}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
