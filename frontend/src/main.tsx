import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { startOpening } from './opening'

try { startOpening() } catch { document.documentElement.classList.remove('op-on') } // 例外でも白画面にしない

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
