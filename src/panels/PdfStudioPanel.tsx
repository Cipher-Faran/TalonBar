import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  FileText,
  FolderOpen,
  Layers,
  Loader2,
  Scissors,
  Trash2,
  X,
} from 'lucide-react'
import { PathInput } from '../components/PathInput'
import { api, pickFiles, pickSavePath, type FileFilter } from '../lib/bridge'
import { errorMessage } from '../lib/errors'
import { baseName, dirName, formatBytes, joinPath, stemOf } from '../lib/format'
import type { PdfInfo, PdfResult, Seeds } from '../lib/types'

const PDF_FILTERS: FileFilter[] = [{ name: 'PDF', extensions: ['pdf'] }]

type Tone = 'ok' | 'error' | 'info'

interface PdfStudioPanelProps {
  seed?: Seeds['pdf']
  onClose: () => void
  onToast: (text: string, tone?: Tone) => void
}

export function PdfStudioPanel({ seed, onClose, onToast }: PdfStudioPanelProps) {
  const [tab, setTab] = useState<'merge' | 'extract'>(seed?.tab ?? 'merge')
  // Merge state
  const [files, setFiles] = useState<string[]>(seed?.tab === 'merge' ? seed.files : [])
  const [mergeOutput, setMergeOutput] = useState('')
  const [mergeBusy, setMergeBusy] = useState(false)
  const [mergeResult, setMergeResult] = useState<PdfResult | null>(null)
  const [mergeError, setMergeError] = useState<string | null>(null)
  // Extract state
  const [source, setSource] = useState(seed?.tab === 'extract' ? seed.files[0] ?? '' : '')
  const [info, setInfo] = useState<PdfInfo | null>(null)
  const [ranges, setRanges] = useState('')
  const [extractOutput, setExtractOutput] = useState('')
  const [extractBusy, setExtractBusy] = useState(false)
  const [extractResult, setExtractResult] = useState<PdfResult | null>(null)
  const [extractError, setExtractError] = useState<string | null>(null)

  useEffect(() => {
    if (!seed) return
    setTab(seed.tab)
    setMergeResult(null)
    setExtractResult(null)
    setMergeError(null)
    setExtractError(null)
    if (seed.tab === 'merge') setFiles(seed.files)
    else setSource(seed.files[0] ?? '')
  }, [seed])

  useEffect(() => {
    setMergeOutput(files[0] ? joinPath(dirName(files[0]), 'merged.pdf') : '')
    setMergeResult(null)
  }, [files])

  useEffect(() => {
    if (!source) {
      setInfo(null)
      setExtractOutput('')
      return
    }
    setExtractOutput(joinPath(dirName(source), `${stemOf(source)}_extracted.pdf`))
    setExtractResult(null)
    let alive = true
    api
      .pdfInfo(source)
      .then((value) => alive && setInfo(value))
      .catch(() => alive && setInfo(null))
    return () => {
      alive = false
    }
  }, [source])

  const addMergeFiles = async () => {
    const picked = await pickFiles({ filters: PDF_FILTERS, multiple: true, title: 'Add PDFs' })
    if (picked.length) setFiles((prev) => [...prev, ...picked.filter((file) => !prev.includes(file))])
  }

  const moveFile = (index: number, delta: number) => {
    setFiles((prev) => {
      const next = [...prev]
      const target = index + delta
      if (target < 0 || target >= next.length) return prev
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  const pickSource = async () => {
    const picked = await pickFiles({ filters: PDF_FILTERS, multiple: false, title: 'Choose a PDF' })
    if (picked[0]) setSource(picked[0])
  }

  const runMerge = async () => {
    setMergeBusy(true)
    setMergeError(null)
    setMergeResult(null)
    try {
      if (files.length < 2) throw new Error('Add at least two PDF files to merge')
      if (!mergeOutput.trim()) throw new Error('Set an output path for the merged PDF')
      const result = await api.mergePdfs(files, mergeOutput.trim())
      setMergeResult(result)
      onToast(`Merged ${files.length} PDFs · ${result.pages} page${result.pages === 1 ? '' : 's'}`, 'ok')
    } catch (error) {
      setMergeError(errorMessage(error))
    } finally {
      setMergeBusy(false)
    }
  }

  const runExtract = async () => {
    setExtractBusy(true)
    setExtractError(null)
    setExtractResult(null)
    try {
      if (!source) throw new Error('Choose a source PDF first')
      if (!ranges.trim()) throw new Error('Type a page range, e.g. 1-3, 6')
      if (!extractOutput.trim()) throw new Error('Set an output path for the new PDF')
      const result = await api.extractPdfPages(source, ranges.trim(), extractOutput.trim())
      setExtractResult(result)
      onToast(`Extracted ${result.pages} page${result.pages === 1 ? '' : 's'}`, 'ok')
    } catch (error) {
      setExtractError(errorMessage(error))
    } finally {
      setExtractBusy(false)
    }
  }

  const chooseMergeOutput = async () => {
    const picked = await pickSavePath(mergeOutput || 'merged.pdf', PDF_FILTERS)
    if (picked) setMergeOutput(picked)
  }

  const chooseExtractOutput = async () => {
    const picked = await pickSavePath(extractOutput || 'extracted.pdf', PDF_FILTERS)
    if (picked) setExtractOutput(picked)
  }

  const resultCard = (result: PdfResult) => (
    <div className="card ok stack" style={{ gap: 6 }}>
      <div className="row">
        <Check size={15} style={{ color: 'var(--good)' }} />
        <span style={{ fontSize: 12.5, fontWeight: 650 }}>Saved</span>
        <span className="grow" />
        <button
          className="btn btn-soft btn-sm"
          onClick={() => api.openTarget(dirName(result.output)).catch((e) => onToast(errorMessage(e), 'error'))}
        >
          <FolderOpen size={12} /> Show in folder
        </button>
      </div>
      <div className="kv">
        <span className="k">Output</span>
        <span className="v mono">{result.output}</span>
      </div>
      <div className="kv">
        <span className="k">Pages</span>
        <span className="v num">{result.pages}</span>
      </div>
      <div className="kv">
        <span className="k">Size</span>
        <span className="v num">{formatBytes(result.sizeBytes)}</span>
      </div>
    </div>
  )

  return (
    <section className="panel" aria-label="PDF Studio">
      <div className="panel-head">
        <div>
          <div className="panel-title">
            <Layers size={15} /> PDF Studio
          </div>
          <div className="panel-sub">
            {tab === 'merge'
              ? 'Add PDFs, set the order with the arrows, then merge. Runs offline with pure Rust.'
              : 'Pick a PDF, type page numbers or ranges like 1-3, 6, and save them as a new PDF.'}
          </div>
        </div>
        <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close PDF Studio">
          <X size={16} />
        </button>
      </div>

      <div className="seg" style={{ marginBottom: 12 }}>
        <button className={tab === 'merge' ? 'on' : ''} onClick={() => setTab('merge')}>
          <Layers size={13} /> Merge PDFs
        </button>
        <button className={tab === 'extract' ? 'on' : ''} onClick={() => setTab('extract')}>
          <Scissors size={13} /> Extract pages
        </button>
      </div>

      {tab === 'merge' ? (
        <div className="stack" style={{ gap: 10 }}>
          <div className="row wrap">
            <button className="btn btn-soft" onClick={addMergeFiles}>
              <FolderOpen size={14} /> Add PDFs
            </button>
            {files.length > 0 && (
              <button className="btn btn-ghost btn-sm" onClick={() => setFiles([])}>
                <Trash2 size={12} /> Clear all
              </button>
            )}
            <span className="hint">{files.length > 0 ? `${files.length} PDF${files.length === 1 ? '' : 's'} in order` : 'or drop PDFs on TalonBar'}</span>
          </div>

          {files.length > 0 ? (
            <div className="stack stagger" style={{ gap: 4, maxHeight: 170, overflowY: 'auto' }}>
              {files.map((file, index) => (
                <div className="item-row" key={file}>
                  <span className="pill num" style={{ height: 24, minWidth: 26, justifyContent: 'center' }}>{index + 1}</span>
                  <FileText size={15} />
                  <span className="grow">
                    <span className="name" style={{ display: 'block' }}>{baseName(file)}</span>
                    <span className="meta" style={{ display: 'block' }}>{file}</span>
                  </span>
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => moveFile(index, -1)} disabled={index === 0} title="Move up">
                    <ArrowUp size={13} />
                  </button>
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => moveFile(index, 1)} disabled={index === files.length - 1} title="Move down">
                    <ArrowDown size={13} />
                  </button>
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))} title="Remove">
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty card">
              <Layers size={20} />
              No PDFs yet. Add two or more files to merge them.
            </div>
          )}

          <PathInput
            placeholder="Paste a .pdf path and press Enter to add it"
            onAdd={(path) => {
              if (!path.toLowerCase().endsWith('.pdf')) {
                onToast('Only .pdf files can be merged', 'error')
                return
              }
              setFiles((prev) => (prev.includes(path) ? prev : [...prev, path]))
            }}
          />

          <div>
            <div className="field-label">Output PDF</div>
            <div className="row">
              <input
                className="input grow mono"
                value={mergeOutput}
                onChange={(event) => setMergeOutput(event.target.value)}
                placeholder="C:\\Users\\you\\Downloads\\merged.pdf"
                spellCheck={false}
              />
              <button className="btn btn-soft" onClick={chooseMergeOutput}>Save as…</button>
            </div>
          </div>

          <div className="row">
            <button className="btn btn-primary" onClick={runMerge} disabled={mergeBusy || files.length < 2 || !mergeOutput.trim()}>
              {mergeBusy ? <Loader2 size={14} className="spin" /> : <Layers size={14} />}
              {mergeBusy ? 'Merging…' : `Merge ${files.length || ''} PDFs`}
            </button>
          </div>

          {mergeError && (
            <div className="card error row" style={{ alignItems: 'flex-start' }}>
              <AlertTriangle size={15} style={{ color: 'var(--bad)', flex: 'none', marginTop: 1 }} />
              <span className="error-text">{mergeError}</span>
            </div>
          )}
          {mergeResult && <div className="calc-value">{resultCard(mergeResult)}</div>}
        </div>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          <div className="row wrap">
            <button className="btn btn-soft" onClick={pickSource}>
              <FolderOpen size={14} /> Choose PDF
            </button>
            {info && (
              <span className="hint">
                {info.pages} page{info.pages === 1 ? '' : 's'} · {formatBytes(info.sizeBytes)}
              </span>
            )}
          </div>

          {source ? (
            <div className="item-row">
              <FileText size={15} />
              <span className="grow">
                <span className="name" style={{ display: 'block' }}>{baseName(source)}</span>
                <span className="meta" style={{ display: 'block' }}>{source}</span>
              </span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setSource('')} title="Remove">
                <Trash2 size={13} />
              </button>
            </div>
          ) : (
            <div className="empty card">
              <FileText size={20} />
              Choose a PDF to extract pages from.
            </div>
          )}

          <PathInput
            placeholder="Paste a .pdf path and press Enter"
            onAdd={(path) => {
              if (!path.toLowerCase().endsWith('.pdf')) {
                onToast('Pick a .pdf file', 'error')
                return
              }
              setSource(path)
            }}
          />

          <div className="row wrap" style={{ alignItems: 'flex-end' }}>
            <div style={{ flex: '1 1 180px' }}>
              <div className="field-label">Pages to keep</div>
              <input
                className="input mono"
                value={ranges}
                onChange={(event) => setRanges(event.target.value)}
                placeholder="e.g. 1-3, 6"
                spellCheck={false}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    event.stopPropagation()
                    if (!extractBusy) runExtract()
                  }
                }}
              />
            </div>
            <span className="hint" style={{ paddingBottom: 8 }}>
              {info ? `Up to ${info.pages} page${info.pages === 1 ? '' : 's'} · order is kept` : 'Use commas for single pages and dashes for ranges'}
            </span>
          </div>

          <div>
            <div className="field-label">Output PDF</div>
            <div className="row">
              <input
                className="input grow mono"
                value={extractOutput}
                onChange={(event) => setExtractOutput(event.target.value)}
                placeholder="C:\\Users\\you\\Downloads\\extracted.pdf"
                spellCheck={false}
              />
              <button className="btn btn-soft" onClick={chooseExtractOutput}>Save as…</button>
            </div>
          </div>

          <div className="row">
            <button className="btn btn-primary" onClick={runExtract} disabled={extractBusy || !source || !ranges.trim() || !extractOutput.trim()}>
              {extractBusy ? <Loader2 size={14} className="spin" /> : <Scissors size={14} />}
              {extractBusy ? 'Extracting…' : 'Extract pages'}
            </button>
          </div>

          {extractError && (
            <div className="card error row" style={{ alignItems: 'flex-start' }}>
              <AlertTriangle size={15} style={{ color: 'var(--bad)', flex: 'none', marginTop: 1 }} />
              <span className="error-text">{extractError}</span>
            </div>
          )}
          {extractResult && <div className="calc-value">{resultCard(extractResult)}</div>}
        </div>
      )}
    </section>
  )
}
