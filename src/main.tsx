import './utils/embed.ts'
import { StrictMode } from 'react'
import { MotionConfig } from 'framer-motion'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles/tokens.css'
import './index.css'
import App from './App.tsx'
import './styles/polish.css'
import './styles/liquid-glass.css'
import './styles/clarity.css'
import './styles/appleSurfaces.css'
import './styles/home.css'
import './styles/page.css'
import './styles/rows.css'
import './styles/menus.css'
import './styles/bar.css'
import './styles/sheets.css'
import './styles/controls.css'

import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { PersistenceStatusBanner } from './components/ui/PersistenceStatusBanner.tsx'
import { SyncBlockingOverlay } from './components/ui/SyncBlockingOverlay.tsx'
import { AppUpdateBanner } from './components/ui/AppUpdateBanner.tsx'

// Sin maximum-scale: bloquear el zoom incumple WCAG 1.4.4. iOS solo amplía al enfocar campos con fuente < 16 px, y
// los campos ya usan 16 px en móvil (lo comprueba tests/mobile.spec.ts).

// Auto-recuperación de chunks desactualizados tras un despliegue en Vercel o PWA
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    console.warn('[Vite] Preload error detected. Reloading page to fetch updated chunks...', event);
    window.location.reload();
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SyncBlockingOverlay />
    <PersistenceStatusBanner />
    <AppUpdateBanner />
    <ErrorBoundary>
      {/* Respeta «Reducir movimiento» del sistema en todas las animaciones */}
      <MotionConfig reducedMotion="user">
        <App />
      </MotionConfig>
    </ErrorBoundary>
  </StrictMode>,
)
