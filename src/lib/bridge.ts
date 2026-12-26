// Single bridge between the React UI and the Rust backend.
// In a browser (no Tauri runtime) every call falls back to mock.ts.
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { mockInvoke, mockListen } from './mock'
import type {
  AppInfo,
  BgResult,
  ConverterMode,
  ConversionResult,
  DockEdge,
  IpInfo,
  LauncherItem,
  Macro,
  MacroRunResult,
  ModelStatus,
  PdfInfo,
  PdfResult,
  PortInfo,
  Settings,
  Telemetry,
} from './types'

export const isTauri =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauri) return invoke<T>(cmd, args)
  return mockInvoke<T>(cmd, args)
}

export function onEvent<T>(event: string, handler: (payload: T) => void): () => void {
  if (!isTauri) {
    return mockListen(event, (payload) => handler(payload as T))
  }
  let unlisten: UnlistenFn | null = null
  let cancelled = false
  listen<T>(event, (e) => handler(e.payload)).then((fn) => {
    if (cancelled) fn()
    else unlisten = fn
  })
  return () => {
    cancelled = true
    unlisten?.()
  }
}

export interface FileFilter {
  name: string
  extensions: string[]
}

export async function pickFiles(opts: {
  filters?: FileFilter[]
  multiple?: boolean
  title?: string
}): Promise<string[]> {
  if (!isTauri) return []
  const result = await openDialog({
    multiple: opts.multiple ?? true,
    directory: false,
    title: opts.title ?? 'Select files',
    filters: opts.filters,
  })
  if (!result) return []
  return Array.isArray(result) ? result : [result]
}

export async function pickDirectory(title = 'Select output folder'): Promise<string | null> {
  if (!isTauri) return null
  const result = await openDialog({ directory: true, multiple: false, title })
  return typeof result === 'string' ? result : null
}

export async function pickSavePath(defaultPath: string, filters?: FileFilter[]): Promise<string | null> {
  if (!isTauri) return null
  const result = await saveDialog({ defaultPath, filters, title: 'Save as' })
  return result ?? null
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (isTauri) await writeText(text)
    else await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export interface ConvertImagesArgs {
  paths: string[]
  format: string
  quality: number
  outputDir?: string | null
}

export interface PdfToImagesArgs {
  path: string
  format: string
  dpi: number
  outputDir?: string | null
}

export const api = {
  // Launcher
  searchLauncher: (query: string, limit = 8) =>
    call<LauncherItem[]>('search_launcher', { query, limit }),
  reindexLauncher: () => call<number>('reindex_launcher'),
  openTarget: (target: string) => call<void>('open_target', { target }),

  // Developer & system commands
  getIpInfo: () => call<IpInfo>('get_ip_info'),
  checkPort: (port: number) => call<PortInfo>('check_port', { port }),
  killPid: (pid: number) => call<void>('kill_pid', { pid }),
  killProcess: (name: string) => call<string[]>('kill_process', { name }),
  systemAction: (action: 'lock' | 'sleep' | 'empty-bin') =>
    call<void>('system_action', { action }),

  // Converter
  convertImages: (args: ConvertImagesArgs) =>
    call<ConversionResult[]>('convert_images', { args }),
  imagesToPdf: (paths: string[], output: string) =>
    call<PdfResult>('images_to_pdf', { args: { paths, output } }),
  pdfToImages: (args: PdfToImagesArgs) =>
    call<ConversionResult[]>('pdf_to_images', { args }),
  documentToPdf: (paths: string[], outputDir?: string | null) =>
    call<ConversionResult[]>('document_to_pdf', { args: { paths, outputDir: outputDir ?? null } }),

  // PDF studio
  pdfInfo: (path: string) => call<PdfInfo>('pdf_info', { path }),
  mergePdfs: (paths: string[], output: string) =>
    call<PdfResult>('merge_pdfs', { args: { paths, output } }),
  extractPdfPages: (input: string, ranges: string, output: string) =>
    call<PdfResult>('extract_pdf_pages', { args: { input, ranges, output } }),

  // Background remover
  bgModelStatus: () => call<ModelStatus>('bg_model_status'),
  downloadBgModel: () => call<ModelStatus>('download_bg_model'),
  removeBackground: (input: string, outputDir?: string | null) =>
    call<BgResult>('remove_background', { args: { input, outputDir: outputDir ?? null } }),
  copyImageToClipboard: (path: string) =>
    call<void>('copy_image_to_clipboard', { path }),

  // Macros, scratchpad, settings
  listMacros: () => call<Macro[]>('list_macros'),
  saveMacros: (macros: Macro[]) => call<void>('save_macros', { macros }),
  runMacro: (id: string) => call<MacroRunResult>('run_macro', { id }),
  loadScratchpad: () => call<string>('load_scratchpad'),
  saveScratchpad: (text: string) => call<void>('save_scratchpad', { text }),
  loadSettings: () => call<Settings>('load_settings'),
  saveSettings: (settings: Settings) => call<void>('save_settings', { settings }),

  // Window shell
  setBarSize: (height: number) => call<void>('set_bar_size', { height }),
  applyEdge: (edge: DockEdge) => call<void>('apply_edge', { edge }),
  startBarDrag: () => call<void>('start_bar_drag'),
  appInfo: () => call<AppInfo>('app_info'),
}

export type { Telemetry, ConverterMode }
