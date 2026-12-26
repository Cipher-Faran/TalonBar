import { useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Inbox, Keyboard, Search, Terminal } from 'lucide-react'

interface Slide {
  icon: typeof Search
  title: string
  text: string
  bullets: string[]
}

const SLIDES: Slide[] = [
  {
    icon: Search,
    title: 'Search everything, instantly',
    text: 'TalonBar indexes your Start Menu shortcuts and pinned folders in Rust, so results appear as you type.',
    bullets: [
      'Start typing an app or folder name — fuzzy matching forgives small typos.',
      'Use ↑ ↓ to move through results and Enter to launch.',
      'Pin folders you use every day from Settings.',
    ],
  },
  {
    icon: Terminal,
    title: 'Commands and a built-in calculator',
    text: 'Type > for developer and system commands. Type = for instant math with one-click copy.',
    bullets: [
      '>ip shows your local and public IP address.',
      '>port 3000 finds the process on a port and lets you kill it.',
      '>kill chrome, >lock, >sleep and >empty-bin act immediately.',
      '= 245 * 18 shows the result as you type. Press Enter to copy it.',
    ],
  },
  {
    icon: Inbox,
    title: 'Drop files on the bar',
    text: 'Drag files from Windows Explorer onto TalonBar. It detects the file type and shows instant action pills.',
    bullets: [
      'Images: Remove BG, Convert Format, Images to PDF.',
      'PDFs: Merge PDFs, Extract Pages, PDF to Images.',
      'Documents (.docx / .xlsx): Convert to PDF.',
      'All file tools run offline on this PC.',
    ],
  },
  {
    icon: Keyboard,
    title: 'Stay in flow',
    text: 'Everything has a shortcut. You can reopen this guide any time with Ctrl + H.',
    bullets: [
      'Alt + Space expands or collapses TalonBar from anywhere in Windows.',
      'Esc closes the current panel or clears the search.',
      'Drag the bar to the top, left or right edge in Settings.',
    ],
  },
]

const SHORTCUTS: [string[], string][] = [
  [['Alt', 'Space'], 'Show / collapse bar'],
  [['Ctrl', 'H'], 'Open this guide'],
  [['↑', '↓'], 'Move through results'],
  [['Enter'], 'Launch or run'],
  [['Esc'], 'Close panel'],
  [['>', '=', 'ip', '…'], 'Commands and math'],
]

interface WalkthroughProps {
  onFinish: () => void
  isFirstRun: boolean
}

export function Walkthrough({ onFinish, isFirstRun }: WalkthroughProps) {
  const [step, setStep] = useState(0)
  const slide = SLIDES[step]
  const last = step === SLIDES.length - 1
  const Icon = slide.icon

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="TalonBar guide">
      <div className="modal">
        <div className="walk-step" key={step}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="walk-icon">
              <Icon size={20} />
            </div>
            <span className="kbd">Step {step + 1} / {SLIDES.length}</span>
          </div>
          <h2>{slide.title}</h2>
          <p>{slide.text}</p>
          <ul className="walk-list stagger">
            {slide.bullets.map((bullet) => (
              <li key={bullet}>
                <Check size={14} />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>

          {last && (
            <div className="shortcut-grid stagger">
              {SHORTCUTS.map(([keys, label]) => (
                <div className="shortcut" key={label}>
                  <span className="muted">{label}</span>
                  <span className="keys">
                    {keys.map((key) => (
                      <span className="kbd" key={key}>
                        {key}
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="walk-footer">
          <button className="btn btn-ghost" onClick={onFinish}>
            {isFirstRun ? 'Skip' : 'Close'}
          </button>
          <div className="dots" aria-hidden="true">
            {SLIDES.map((_, index) => (
              <i key={index} className={index === step ? 'on' : ''} />
            ))}
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn btn-soft" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
              <ChevronLeft size={14} /> Back
            </button>
            {last ? (
              <button className="btn btn-primary" onClick={onFinish}>
                Start using TalonBar <Check size={14} />
              </button>
            ) : (
              <button className="btn btn-primary" onClick={() => setStep((s) => Math.min(SLIDES.length - 1, s + 1))}>
                Next <ChevronRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
