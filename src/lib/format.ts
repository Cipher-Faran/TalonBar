export type FileKind = 'image' | 'pdf' | 'doc' | 'other'

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'jfif', 'jpe', 'jif', 'webp', 'bmp', 'ico', 'gif', 'tif', 'tiff'])
const DOC_EXT = new Set(['docx', 'xlsx', 'doc', 'xls'])

export function extOf(path: string): string {
  const name = baseName(path)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/** Works with both Windows and POSIX separators. */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

export function stemOf(path: string): string {
  const name = baseName(path)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

export function dirName(path: string): string {
  const index = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'))
  return index > 0 ? path.slice(0, index) : path
}

export function joinPath(dir: string, name: string): string {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/'
  return dir.replace(/[\\/]+$/, '') + sep + name
}

export function fileKind(path: string): FileKind {
  const ext = extOf(path)
  if (IMAGE_EXT.has(ext)) return 'image'
  if (ext === 'pdf') return 'pdf'
  if (DOC_EXT.has(ext)) return 'doc'
  return 'other'
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function formatSpeed(kbps: number): string {
  if (kbps < 100) return `${kbps.toFixed(0)} KB/s`
  if (kbps < 1024) return `${kbps.toFixed(0)} KB/s`
  return `${(kbps / 1024).toFixed(1)} MB/s`
}

export function kindLabel(kind: FileKind): string {
  switch (kind) {
    case 'image':
      return 'Image'
    case 'pdf':
      return 'PDF'
    case 'doc':
      return 'Document'
    default:
      return 'File'
  }
}

export function textBytes(text: string): number {
  return new TextEncoder().encode(text).length
}
