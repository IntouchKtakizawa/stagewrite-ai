import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Self-hosted fonts: no third-party requests. Fraunces uses the weight + softness axes only.
import '@fontsource-variable/fraunces/soft.css'
import '@fontsource-variable/fraunces/soft-italic.css'
import '@fontsource-variable/instrument-sans/wght.css'
import '@fontsource/dm-mono/latin-400.css'
import '@fontsource/dm-mono/latin-500.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/controls.css'
import './styles/shell.css'
import './features/settings/motion.ts'
import App from './App.tsx'
import { initLibrary, loadLibrary, unreadableCount } from './state/library.ts'
import { preloadAll, preloadVisible } from './app/parts.ts'
import { firstVisit, settleLevel } from './app/studio.tsx'
import { engine } from './audio/engine.ts'
import { watchKeyboard } from './app/keyboard.ts'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'

// Songs and the editor that was open are read before the first render, so the workspace never
// flashes an empty song or an empty pane.
// Someone who has not been here before begins with the first screen, and only the library knows who that is.
const library = initLibrary().then((r) => { settleLevel(loadLibrary().length + unreadableCount() > 0, /^#s=./.test(location.hash)); return r })
const [report] = await Promise.all([library, firstVisit() ? library.then(preloadVisible) : preloadVisible()])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App report={report} />
    </ErrorBoundary>
  </StrictMode>,
)

watchKeyboard()
// Out of the way of the first picture: get the audio device ready, then fetch the other editors.
setTimeout(() => { engine.warm(); void preloadAll() }, 400)
