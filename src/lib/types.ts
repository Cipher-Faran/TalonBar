export type Theme = 'obsidian' | 'emerald' | 'slate'
export type DockEdge = 'top' | 'left' | 'right'
export type PanelId =
  | 'tools'
  | 'converter'
  | 'pdf'
  | 'bg'
  | 'macros'
  | 'scratchpad'
  | 'pomodoro'
  | 'settings'

export type ConverterMode = 'image' | 'img2pdf' | 'pdf2img' | 'docs'

export interface PinnedItem {
  id: string
  name: string
  path: string
}

export interface Settings {
  theme: Theme
  edge: DockEdge
  autoHide: boolean
  hotkey: string
  pinned: PinnedItem[]
  onboarded: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'obsidian',
  edge: 'top',
  autoHide: true,
  hotkey: 'Alt + Space',
  pinned: [],
  onboarded: false,
}

export interface LauncherItem {
  id: string
  name: string
  path: string
  kind: 'app' | 'folder' | 'pinned' | 'file'
}

export interface Telemetry {
  cpu: number
  ramUsedMb: number
  ramTotalMb: number
  downKbps: number
  upKbps: number
}

export interface IpInfo {
  local: string
  public: string | null
  error: string | null
}

export interface PortInfo {
  port: number
  pid: number
  process: string
}

export interface ConversionResult {
  input: string
  output: string | null
  ok: boolean
  error: string | null
  sizeBytes: number | null
}

export interface PdfResult {
  output: string
  pages: number
  sizeBytes: number
}

export interface PdfInfo {
  pages: number
  sizeBytes: number
}

export interface ModelStatus {
  ready: boolean
  path: string
  sizeMb: number
}

export interface ModelProgress {
  downloaded: number
  total: number
  percent: number
}

export interface BgResult {
  output: string
  preview: string
  ms: number
}

export interface Macro {
  id: string
  name: string
  items: string[]
}

export interface MacroDraft {
  id: string | null
  name: string
  items: string
}

export interface MacroRunResult {
  launched: number
  skipped: string[]
}

export interface CommandCard {
  title: string
  lines: { label: string; value: string; mono?: boolean }[]
  copy?: string | null
  pid?: number | null
  canKill?: boolean
  tone?: 'ok' | 'warn' | 'error'
}

export interface Seeds {
  converter?: { mode: ConverterMode; files: string[] }
  pdf?: { tab: 'merge' | 'extract'; files: string[] }
  bg?: { file: string }
}

export interface AppInfo {
  version: string
  platform: string
  hotkey: string
  dataDir: string
}
