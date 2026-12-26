import { useState } from 'react'
import { Plus } from 'lucide-react'

interface PathInputProps {
  placeholder: string
  onAdd: (path: string) => void
}

/** Lets the user paste a path by hand (also handy in browser demo mode). */
export function PathInput({ placeholder, onAdd }: PathInputProps) {
  const [value, setValue] = useState('')
  const submit = () => {
    const trimmed = value.trim().replace(/^"|"$/g, '')
    if (!trimmed) return
    onAdd(trimmed)
    setValue('')
  }
  return (
    <div className="row" style={{ gap: 6 }}>
      <input
        className="input grow"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            event.stopPropagation()
            submit()
          }
        }}
        placeholder={placeholder}
        spellCheck={false}
      />
      <button className="btn btn-soft" onClick={submit} disabled={!value.trim()} title="Add this path">
        <Plus size={14} /> Add
      </button>
    </div>
  )
}
