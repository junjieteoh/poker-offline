import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import './styles.css'
import './theme.css'

let updateAvailable = false
const updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh() {
    updateAvailable = true
    maybeUpdate()
  },
})
function maybeUpdate() {
  if (updateAvailable && !location.pathname.startsWith('/room/')) void updateServiceWorker(true)
}
window.addEventListener('popstate', maybeUpdate)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
