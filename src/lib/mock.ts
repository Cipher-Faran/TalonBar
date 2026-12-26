// Browser demo backend. Used only when TalonBar runs in a normal browser
// (for UI preview and development). Inside Tauri, bridge.ts calls Rust.
import { baseName, dirName, extOf, joinPath, stemOf } from './format'
import { evaluateExpression } from './calc'
import {
  DEFAULT_SETTINGS,
  type BgResult,
  type ConversionResult,
  type LauncherItem,
  type Macro,
  type ModelStatus,
  type PdfResult,
  type Settings,
  type Telemetry,
} from './types'

type Handler = (payload: unknown) => void
const handlers = new Map<string, Set<Handler>>()

const DEMO_ITEMS: LauncherItem[] = [
  { id: 'demo-1', name: 'Visual Studio Code', path: 'C:\\Users\\you\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe', kind: 'app' },
  { id: 'demo-2', name: 'Windows Terminal', path: 'C:\\Program Files\\WindowsApps\\Microsoft.WindowsTerminal.exe', kind: 'app' },
  { id: 'demo-3', name: 'Notepad', path: 'C:\\Windows\\System32\\notepad.exe', kind: 'app' },
  { id: 'demo-4', name: 'Calculator', path: 'C:\\Windows\\System32\\calc.exe', kind: 'app' },
  { id: 'demo-5', name: 'Paint', path: 'C:\\Windows\\System32\\mspaint.exe', kind: 'app' },
  { id: 'demo-6', name: 'Snipping Tool', path: 'C:\\Windows\\System32\\SnippingTool.exe', kind: 'app' },
  { id: 'demo-7', name: 'Downloads', path: 'C:\\Users\\you\\Downloads', kind: 'folder' },
  { id: 'demo-8', name: 'Projects', path: 'D:\\Projects', kind: 'folder' },
  { id: 'demo-9', name: 'Documents', path: 'C:\\Users\\you\\Documents', kind: 'folder' },
  { id: 'demo-10', name: 'Settings', path: 'C:\\Windows\\ImmersiveControlPanel', kind: 'app' },
]

const DEMO_MACROS: Macro[] = [
  { id: 'dev-mode', name: 'Dev Mode', items: ['code', 'wt', 'https://github.com', 'http://localhost:3000'] },
  { id: 'focus', name: 'Focus', items: ['notepad', 'https://calendar.google.com'] },
]

const store: { macros: Macro[]; settings: Settings | null } = { macros: DEMO_MACROS, settings: null }
let telemetryTimer: ReturnType<typeof setInterval> | null = null

function emitMock(event: string, payload: unknown) {
  handlers.get(event)?.forEach((handler) => handler(payload))
}

function startTelemetry() {
  if (telemetryTimer) return
  let tick = 0
  telemetryTimer = setInterval(() => {
    tick += 1
    const payload: Telemetry = {
      cpu: Math.max(3, 14 + Math.sin(tick / 2.3) * 9 + Math.random() * 4),
      ramUsedMb: 5120 + Math.sin(tick / 3.1) * 140 + Math.random() * 30,
      ramTotalMb: 16384,
      downKbps: Math.max(0, 180 + Math.sin(tick / 1.7) * 160 + Math.random() * 90),
      upKbps: Math.max(0, 42 + Math.cos(tick / 2.1) * 38 + Math.random() * 22),
    }
    emitMock('talon://telemetry', payload)
  }, 2000)
}

export function mockListen(event: string, handler: Handler): () => void {
  let set = handlers.get(event)
  if (!set) {
    set = new Set()
    handlers.set(event, set)
  }
  set.add(handler)
  if (event === 'talon://telemetry') startTelemetry()
  return () => {
    set?.delete(handler)
  }
}

function readSettings(): Settings {
  if (store.settings) return store.settings
  try {
    const raw = localStorage.getItem('talonbar.settings')
    if (raw) store.settings = { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Settings) }
  } catch {
    // ignore corrupt demo storage
  }
  if (!store.settings) store.settings = { ...DEFAULT_SETTINGS }
  return store.settings
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isSubsequence(needle: string, haystack: string): boolean {
  let index = 0
  for (const char of haystack) {
    if (char === needle[index]) index++
    if (index === needle.length) return true
  }
  return needle.length === 0
}

function fakeConverted(input: string, newExt: string): string {
  return joinPath(dirName(input), `${stemOf(input)}_converted.${newExt}`)
}

function demoBgPreview(): string {
  const canvas = document.createElement('canvas')
  canvas.width = 360
  canvas.height = 260
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  const size = 12
  for (let y = 0; y < canvas.height; y += size) {
    for (let x = 0; x < canvas.width; x += size) {
      ctx.fillStyle = (x / size + y / size) % 2 === 0 ? '#1b2230' : '#232c3d'
      ctx.fillRect(x, y, size, size)
    }
  }
  const gradient = ctx.createLinearGradient(70, 40, 300, 230)
  gradient.addColorStop(0, '#8aa4ff')
  gradient.addColorStop(1, '#38bdf8')
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.ellipse(180, 130, 96, 82, -0.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.beginPath()
  ctx.ellipse(180, 130, 46, 40, 0.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalCompositeOperation = 'source-over'
  return canvas.toDataURL('image/png')
}

async function mockHandle(cmd: string, args: Record<string, unknown> | undefined): Promise<unknown> {
  const a = args ?? {}
  switch (cmd) {
    case 'search_launcher': {
      const query = String(a.query ?? '').trim().toLowerCase()
      const limit = Number(a.limit ?? 8)
      const pinned: LauncherItem[] = readSettings().pinned.map((p) => ({ ...p, kind: 'folder' }))
      const items = [...pinned, ...DEMO_ITEMS]
      if (!query) return items.slice(0, limit)
      return items
        .filter((item) => isSubsequence(query, item.name.toLowerCase()) || item.path.toLowerCase().includes(query))
        .slice(0, limit)
    }
    case 'reindex_launcher':
      return DEMO_ITEMS.length
    case 'open_target': {
      const target = String(a.target ?? '')
      if (/^https?:\/\//.test(target)) window.open(target, '_blank', 'noopener')
      return null
    }
    case 'get_ip_info':
      await wait(350)
      return { local: '192.168.1.24', public: '103.221.14.87', error: null }
    case 'check_port': {
      const port = Number(a.port)
      await wait(250)
      if (port === 3000) return { port, pid: 14820, process: 'node.exe' }
      throw new Error(`Nothing is listening on port ${port}`)
    }
    case 'kill_pid':
    case 'kill_process':
      await wait(200)
      return cmd === 'kill_process' ? ['node.exe'] : null
    case 'system_action':
      return null
    case 'convert_images': {
      const req = a.args as { paths: string[]; format: string }
      await wait(900)
      return req.paths.map((input): ConversionResult => {
        const output = fakeConverted(input, req.format === 'jpeg' ? 'jpg' : req.format)
        return { input, output, ok: true, error: null, sizeBytes: 184320 }
      })
    }
    case 'images_to_pdf': {
      const req = a.args as { paths: string[]; output: string }
      await wait(1100)
      return { output: req.output, pages: req.paths.length, sizeBytes: req.paths.length * 220_000 }
    }
    case 'pdf_to_images': {
      const req = a.args as { path: string; format: string; outputDir?: string }
      await wait(1200)
      const dir = req.outputDir || dirName(req.path)
      const stamp = Date.now().toString(36)
      return [1, 2, 3].map((page): ConversionResult => ({
        input: req.path,
        output: joinPath(dir, `${stemOf(req.path)}_page_${String(page).padStart(2, '0')}.${req.format}`),
        ok: true,
        error: null,
        sizeBytes: 512000 + page * 1024 + stamp.length,
      }))
    }
    case 'document_to_pdf': {
      const req = a.args as { paths: string[]; outputDir?: string }
      await wait(1500)
      return req.paths.map((input): ConversionResult => ({
        input,
        output: joinPath(req.outputDir || dirName(input), `${stemOf(input)}.pdf`),
        ok: true,
        error: null,
        sizeBytes: 340_000,
      }))
    }
    case 'pdf_info': {
      await wait(150)
      const pages = 1 + (baseName(String(a.path ?? '')).length % 11)
      return { pages, sizeBytes: 1_485_000 }
    }
    case 'merge_pdfs': {
      const req = a.args as { paths: string[]; output: string }
      await wait(1000)
      const pages = req.paths.length * 2 + 1
      return { output: req.output, pages, sizeBytes: 1_200_000 + pages * 90_000 } satisfies PdfResult
    }
    case 'extract_pdf_pages': {
      const req = a.args as { output: string; ranges: string }
      await wait(800)
      const count = req.ranges.split(',').length * 2
      return { output: req.output, pages: Math.max(1, count), sizeBytes: 480_000 } satisfies PdfResult
    }
    case 'bg_model_status': {
      return { ready: true, path: '(demo) %APPDATA%\\com.talonbar.app\\models\\u2netp.onnx', sizeMb: 4.36 } satisfies ModelStatus
    }
    case 'download_bg_model': {
      for (let step = 0; step <= 20; step++) {
        await wait(90)
        emitMock('talon://model-progress', { downloaded: step * 228_743, total: 4_574_861, percent: step * 5 })
      }
      return { ready: true, path: '(demo) %APPDATA%\\com.talonbar.app\\models\\u2netp.onnx', sizeMb: 4.36 } satisfies ModelStatus
    }
    case 'remove_background': {
      const req = a.args as { input: string; outputDir?: string }
      await wait(1400)
      const output = joinPath(req.outputDir || dirName(req.input), `${stemOf(req.input)}_nobg.png`)
      return { output, preview: demoBgPreview(), ms: 1380 } satisfies BgResult
    }
    case 'copy_image_to_clipboard':
      return null
    case 'list_macros':
      return store.macros
    case 'save_macros':
      store.macros = (a.macros as Macro[]) ?? store.macros
      return null
    case 'run_macro': {
      const macros = store.macros
      const macro = macros.find((m) => m.id === String(a.id))
      if (!macro) throw new Error('Macro not found')
      await wait(150)
      return { launched: macro.items.length, skipped: [] }
    }
    case 'load_scratchpad':
      return localStorage.getItem('talonbar.scratchpad') ?? ''
    case 'save_scratchpad':
      localStorage.setItem('talonbar.scratchpad', String(a.text ?? ''))
      return null
    case 'load_settings':
      return readSettings()
    case 'save_settings':
      store.settings = a.settings as Settings
      localStorage.setItem('talonbar.settings', JSON.stringify(store.settings))
      return null
    case 'set_bar_size':
    case 'apply_edge':
      return null
    case 'evaluate':
      return evaluateExpression(String(a.expr ?? ''))
    default:
      throw new Error(`Demo mode: command "${cmd}" is not available in the browser`)
  }
}

export async function mockInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const result = await mockHandle(cmd, args)
  return result as T
}

export function demoFilePath(name: string): string {
  return `C:\\Users\\you\\Downloads\\${name || baseName(name)}`
}

export function demoExtension(path: string): string {
  return extOf(path)
}
