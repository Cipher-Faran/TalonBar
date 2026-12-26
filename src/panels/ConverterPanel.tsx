import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  FileText,
  FolderOpen,
  Loader2,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import { PathInput } from '../components/PathInput'
import { api, pickDirectory, pickFiles, pickSavePath, type FileFilter } from '../lib/bridge'
import { errorMessage } from '../lib/errors'
import { baseName, dirName, fileKind, formatBytes, joinPath, kindLabel, stemOf, type FileKind } from '../lib/format'
import type { ConversionResult, ConverterMode, PdfResult, Seeds } from '../lib/types'

const IMAGE_FILTERS: FileFilter[] = [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'jfif', 'jpe', 'webp', 'bmp', 'ico', 'gif', 'tif', 'tiff'] }]
const DOC_FILTERS: FileFilter[] = [{ name: 'Documents', extensions: ['docx', 'xlsx', 'doc', 'xls'] }]
const PDF_FILTERS: FileFilter[] = [{ name: 'PDF', extensions: ['pdf'] }]

const MODES: { id: ConverterMode; label: string }[] = [
  { id: 'image', label: 'Images' },
  { id: 'img2pdf', label: 'Images → PDF' },
  { id: 'pdf2img', label: 'PDF → Images' },
  { id: 'docs', label: 'Docs → PDF' },
]

const MODE_SUB: Record<ConverterMode, string> = {
  image: 'Batch convert PNG, JPG, WEBP, BMP and ICO offline. Quality applies to JPG and WEBP.',
  img2pdf: 'Combine several images into one PDF. Each image becomes one page.',
  pdf2img: 'Render PDF pages to high-resolution PNG or JPG images.',
  docs: 'Convert Word (.docx) and Excel (.xlsx) files to PDF with Office or LibreOffice.',
}

type Tone = 'ok' | 'error' | 'info'

interface ConverterPanelProps {
  seed?: Seeds['converter']
  onClose: () => void
  onToast: (text: string, tone?: Tone) => void
}

function expects(mode: ConverterMode): FileKind {
  return mode === 'docs' ? 'doc' : mode === 'pdf2img' ? 'pdf' : 'image'
}

export function ConverterPanel({ seed, onClose, onToast }: ConverterPanelProps) {
  const [mode, setMode] = useState<ConverterMode>(seed?.mode ?? 'image')
  const [files, setFiles] = useState<string[]>(seed && seed.mode !== 'pdf2img' ? seed.files : [])
  const [pdfFile, setPdfFile] = useState(seed?.mode === 'pdf2img' ? seed.files[0] ?? '' : '')
  const [format, setFormat] = useState('png')
  const [quality, setQuality] = useState(85)
  const [dpi, setDpi] = useState(150)
  const [outputDir, setOutputDir] = useState<string | null>(null)
  const [pdfOutput, setPdfOutput] = useState('')
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<ConversionResult[]>([])
  const [pdfResult, setPdfResult] = useState<PdfResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  // A new drag-and-drop action re-seeds the open panel.
  useEffect(() => {
    if (!seed) return
    setMode(seed.mode)
    setResults([])
    setPdfResult(null)
    setError(null)
    setOutputDir(null)
    if (seed.mode === 'pdf2img') setPdfFile(seed.files[0] ?? '')
    else setFiles(seed.files)
  }, [seed])

  // Keep the default "images → PDF" output next to the first image.
  useEffect(() => {
    if (mode !== 'img2pdf' || !files[0]) {
      setPdfOutput('')
      return
    }
    setPdfOutput(joinPath(outputDir ?? dirName(files[0]), `${stemOf(files[0])}.pdf`))
  }, [mode, files, outputDir])

  const activeFiles = useMemo(() => (mode === 'pdf2img' ? (pdfFile ? [pdfFile] : []) : files), [mode, pdfFile, files])

  const switchMode = (next: ConverterMode) => {
    setMode(next)
    setResults([])
    setPdfResult(null)
    setError(null)
    setOutputDir(null)
    if (next === 'image' || next === 'img2pdf') {
      setFiles((prev) => prev.filter((file) => fileKind(file) === 'image'))
      setFormat((prev) => (prev === 'jpeg' ? 'png' : prev))
    } else if (next === 'docs') {
      setFiles((prev) => prev.filter((file) => fileKind(file) === 'doc'))
    } else {
      setFormat((prev) => (prev === 'webp' || prev === 'bmp' || prev === 'ico' ? 'png' : prev))
      setPdfFile((prev) => prev || files.find((file) => fileKind(file) === 'pdf') || '')
    }
  }

  const addFiles = async () => {
    const filters = mode === 'docs' ? DOC_FILTERS : mode === 'pdf2img' ? PDF_FILTERS : IMAGE_FILTERS
    const picked = await pickFiles({ filters, multiple: mode !== 'pdf2img', title: 'Choose files' })
    if (picked.length === 0) {
      if (mode !== 'pdf2img') {
        onToast('Tip: paste a full file path below to add it by hand', 'info')
      }
      return
    }
    if (mode === 'pdf2img') {
      setPdfFile(picked[0])
      setResults([])
    } else {
      setFiles((prev) => [...prev, ...picked.filter((file) => !prev.includes(file))])
    }
  }

  const addPath = (path: string) => {
    const kind = fileKind(path)
    const want = expects(mode)
    if (mode === 'pdf2img') {
      if (kind !== 'pdf') {
        onToast('Pick a .pdf file for PDF → Images', 'error')
        return
      }
      setPdfFile(path)
    } else {
      if (kind !== want) {
        onToast(`This mode needs a ${kindLabel(want).toLowerCase()} file`, 'error')
        return
      }
      setFiles((prev) => (prev.includes(path) ? prev : [...prev, path]))
    }
    setResults([])
    setPdfResult(null)
  }

  const removeFile = (path: string) => {
    setFiles((prev) => prev.filter((file) => file !== path))
    if (pdfFile === path) setPdfFile('')
  }

  const chooseOutputDir = async () => {
    const dir = await pickDirectory()
    if (dir) setOutputDir(dir)
  }

  const choosePdfOutput = async () => {
    const picked = await pickSavePath(pdfOutput || 'images.pdf', PDF_FILTERS)
    if (picked) setPdfOutput(picked)
  }

  const run = async () => {
    setBusy(true)
    setError(null)
    setResults([])
    setPdfResult(null)
    try {
      if (mode === 'image') {
        if (files.length === 0) return
        const res = await api.convertImages({ paths: files, format, quality, outputDir })
        setResults(res)
        const ok = res.filter((item) => item.ok).length
        onToast(`${ok} of ${res.length} image${res.length === 1 ? '' : 's'} converted`, ok === res.length ? 'ok' : 'error')
      } else if (mode === 'img2pdf') {
        if (files.length === 0) return
        if (!pdfOutput.trim()) throw new Error('Set an output PDF path first')
        const res = await api.imagesToPdf(files, pdfOutput.trim())
        setPdfResult(res)
        onToast(`PDF created · ${res.pages} page${res.pages === 1 ? '' : 's'}`, 'ok')
      } else if (mode === 'pdf2img') {
        if (!pdfFile) throw new Error('Pick a PDF file first')
        const res = await api.pdfToImages({ path: pdfFile, format, dpi, outputDir })
        setResults(res)
        const ok = res.filter((item) => item.ok).length
        onToast(`${ok} page${res.length === 1 ? '' : 's'} exported`, ok === res.length ? 'ok' : 'error')
      } else {
        if (files.length === 0) return
        const res = await api.documentToPdf(files, outputDir)
        setResults(res)
        const ok = res.filter((item) => item.ok).length
        onToast(`${ok} of ${res.length} document${res.length === 1 ? '' : 's'} converted`, ok === res.length ? 'ok' : 'error')
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const isDoc = mode === 'docs'
  const isPdf2Img = mode === 'pdf2img'
  const acceptsImages = mode === 'image' || mode === 'img2pdf'
  const showQuality = (mode === 'image' || isPdf2Img) && ['jpg', 'jpeg', 'webp'].includes(format)
  const formats = isPdf2Img
    ? [
        { value: 'png', label: 'PNG' },
        { value: 'jpg', label: 'JPG' },
      ]
    : [
        { value: 'png', label: 'PNG' },
        { value: 'jpg', label: 'JPG' },
        { value: 'webp', label: 'WEBP' },
        { value: 'bmp', label: 'BMP' },
        { value: 'ico', label: 'ICO' },
      ]

  const canRun = !busy && activeFiles.length > 0 && (mode !== 'img2pdf' || Boolean(pdfOutput.trim()))
  const runLabel =
    mode === 'image'
      ? `Convert ${files.length || ''} image${files.length === 1 ? '' : 's'}`
      : mode === 'img2pdf'
        ? `Create PDF from ${files.length || ''} image${files.length === 1 ? '' : 's'}`
        : isPdf2Img
          ? 'Export pages to images'
          : `Convert ${files.length || ''} document${files.length === 1 ? '' : 's'} to PDF`

  return (
    <section className="panel" aria-label="Image and file converter">
      <div className="panel-head">
        <div>
          <div className="panel-title">
            <Wand2 size={15} /> Image &amp; File Converter
          </div>
          <div className="panel-sub">{MODE_SUB[mode]}</div>
        </div>
        <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close converter">
          <X size={16} />
        </button>
      </div>

      <div className="seg" style={{ marginBottom: 12 }}>
        {MODES.map((item) => (
          <button key={item.id} className={mode === item.id ? 'on' : ''} onClick={() => switchMode(item.id)}>
            {item.label}
          </button>
        ))}
      </div>

      <div className="stack" style={{ gap: 10 }}>
        {/* Input selection */}
        {isPdf2Img ? (
          <>
            <div className="row wrap">
              <button className="btn btn-soft" onClick={addFiles}>
                <FolderOpen size={14} /> Choose PDF
              </button>
              {pdfFile && <span className="hint truncate grow" title={pdfFile}>{baseName(pdfFile)}</span>}
            </div>
            {pdfFile && (
              <div className="item-row">
                <FileText size={15} />
                <span className="grow">
                  <span className="name" style={{ display: 'block' }}>{baseName(pdfFile)}</span>
                  <span className="meta" style={{ display: 'block' }}>{pdfFile}</span>
                </span>
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { setPdfFile(''); setResults([]) }} title="Remove">
                  <Trash2 size={13} />
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="row wrap">
              <button className="btn btn-soft" onClick={addFiles}>
                <FolderOpen size={14} /> Add {isDoc ? 'documents' : 'images'}
              </button>
              {files.length > 0 && (
                <button className="btn btn-ghost btn-sm" onClick={() => { setFiles([]); setResults([]) }}>
                  <Trash2 size={12} /> Clear all
                </button>
              )}
              <span className="hint">{files.length > 0 ? `${files.length} selected` : 'or drop files on TalonBar'}</span>
            </div>
            {files.length > 0 && (
              <div className="stack stagger" style={{ gap: 4, maxHeight: 132, overflowY: 'auto' }}>
                {files.map((file) => (
                  <div className="item-row" key={file}>
                    <FileText size={15} />
                    <span className="grow">
                      <span className="name" style={{ display: 'block' }}>{baseName(file)}</span>
                      <span className="meta" style={{ display: 'block' }}>{file}</span>
                    </span>
                    <button className="btn btn-ghost btn-icon btn-sm" onClick={() => removeFile(file)} title="Remove">
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        <PathInput
          placeholder={isPdf2Img ? 'Paste a .pdf path and press Enter' : isDoc ? 'Paste a .docx / .xlsx path and press Enter' : 'Paste an image path and press Enter'}
          onAdd={addPath}
        />

        {/* Options */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(mode === 'image' || isPdf2Img) && (
            <div className="row wrap" style={{ gap: 10 }}>
              <div>
                <div className="field-label">Output format</div>
                <div className="seg">
                  {formats.map((item) => (
                    <button key={item.value} className={format === item.value ? 'on' : ''} onClick={() => setFormat(item.value)}>
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              {isPdf2Img && (
                <div>
                  <div className="field-label">Resolution (DPI)</div>
                  <div className="seg">
                    {[96, 150, 200, 300].map((value) => (
                      <button key={value} className={dpi === value ? 'on' : ''} onClick={() => setDpi(value)}>
                        {value}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {showQuality && (
            <div>
              <div className="field-label">
                Quality · <span className="num" style={{ color: 'var(--ink)' }}>{quality}</span>
              </div>
              <input
                className="range"
                type="range"
                min={10}
                max={100}
                step={1}
                value={quality}
                onChange={(event) => setQuality(Number(event.target.value))}
              />
            </div>
          )}

          {mode === 'img2pdf' ? (
            <div>
              <div className="field-label">Output PDF</div>
              <div className="row">
                <input
                  className="input grow mono"
                  value={pdfOutput}
                  onChange={(event) => setPdfOutput(event.target.value)}
                  placeholder="C:\\Users\\you\\Downloads\\images.pdf"
                  spellCheck={false}
                />
                <button className="btn btn-soft" onClick={choosePdfOutput} title="Choose output file">
                  Save as…
                </button>
              </div>
            </div>
          ) : (
            <div>
              <div className="field-label">Output folder</div>
              <div className="row wrap">
                <span className="hint grow truncate" title={outputDir ?? undefined}>
                  {outputDir ?? 'Same folder as each source file'}
                </span>
                <button className="btn btn-soft btn-sm" onClick={chooseOutputDir}>
                  <FolderOpen size={12} /> Choose…
                </button>
                {outputDir && (
                  <button className="btn btn-ghost btn-sm" onClick={() => setOutputDir(null)}>
                    Reset
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="row">
          <button className="btn btn-primary" onClick={run} disabled={!canRun}>
            {busy ? <Loader2 size={14} className="spin" /> : <Wand2 size={14} />}
            {busy ? 'Working…' : runLabel}
          </button>
          {showQuality && !acceptsImages && <span className="hint">Quality {quality}</span>}
        </div>

        {error && (
          <div className="card error row" style={{ alignItems: 'flex-start' }}>
            <AlertTriangle size={15} style={{ color: 'var(--bad)', flex: 'none', marginTop: 1 }} />
            <span className="error-text">{error}</span>
          </div>
        )}

        {pdfResult && (
          <div className="card ok stack" style={{ gap: 6 }}>
            <div className="row">
              <Check size={15} style={{ color: 'var(--good)' }} />
              <span style={{ fontSize: 12.5, fontWeight: 650 }}>PDF created</span>
              <span className="grow" />
              <button className="btn btn-soft btn-sm" onClick={() => api.openTarget(dirName(pdfResult.output)).catch((e) => onToast(errorMessage(e), 'error'))}>
                <FolderOpen size={12} /> Show in folder
              </button>
            </div>
            <div className="kv">
              <span className="k">Saved to</span>
              <span className="v mono">{pdfResult.output}</span>
            </div>
            <div className="kv">
              <span className="k">Pages</span>
              <span className="v num">{pdfResult.pages}</span>
            </div>
            <div className="kv">
              <span className="k">Size</span>
              <span className="v num">{formatBytes(pdfResult.sizeBytes)}</span>
            </div>
          </div>
        )}

        {results.length > 0 && (
          <div className="stack stagger" style={{ gap: 4 }}>
            <div className="section-label" style={{ margin: '2px 4px' }}>
              Results · {results.filter((item) => item.ok).length} of {results.length} done
            </div>
            {results.map((item, index) => (
              <div className="item-row" key={`${item.input}-${index}`} title={item.output ?? item.error ?? item.input}>
                {item.ok ? (
                  <Check size={15} style={{ color: 'var(--good)' }} />
                ) : (
                  <AlertTriangle size={15} style={{ color: 'var(--bad)' }} />
                )}
                <span className="grow">
                  <span className="name" style={{ display: 'block' }}>
                    {item.output ? baseName(item.output) : baseName(item.input)}
                  </span>
                  <span className="meta" style={{ display: 'block' }}>
                    {item.ok && item.output ? item.output : item.error ?? 'Conversion failed'}
                  </span>
                </span>
                {item.ok && item.sizeBytes != null && <span className="hint num nowrap">{formatBytes(item.sizeBytes)}</span>}
                {item.ok && item.output && (
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => api.openTarget(dirName(item.output!)).catch((e) => onToast(errorMessage(e), 'error'))}
                    title="Show in folder"
                  >
                    <FolderOpen size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
