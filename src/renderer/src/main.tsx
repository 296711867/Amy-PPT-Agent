import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { RendererErrorBoundary } from './components/RendererErrorBoundary'
import { LangProvider } from './i18n'
import { initializeCachedUiTheme } from './theme/ui-theme'
import './index.css'

initializeCachedUiTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RendererErrorBoundary>
      <LangProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </LangProvider>
    </RendererErrorBoundary>
  </StrictMode>
)
