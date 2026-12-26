import { createRoot } from 'react-dom/client'
import './styles.css'
import { App } from './App'
import { isTauri } from './lib/bridge'

// Browser preview gets a page backdrop; inside Tauri the window stays transparent.
if (!isTauri) document.body.classList.add('demo')

createRoot(document.getElementById('root')!).render(<App />)
