import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { startOpening } from './opening'
import { readStage2, SchoolPreview } from './stage2'

const school = readStage2() === 'school' // 学校向け画面の将来イメージ（?stage2=school）
try { if (!school) startOpening() } catch { document.documentElement.classList.remove('op-on') } // 例外でも白画面にしない

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {school ? <SchoolPreview /> : <App />}
  </StrictMode>,
)
