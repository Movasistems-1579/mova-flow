import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './app/App'
import { ErrorBoundary } from './app/ErrorBoundary'
import './styles.css'
import { movaIdAtivo, movaIdEntrar, separarPorUsuario } from './lib/movaId'

async function iniciar() {
  const root = ReactDOM.createRoot(document.getElementById('root')!)
  if (movaIdAtivo) {
    let r: Awaited<ReturnType<typeof movaIdEntrar>>
    try { r = await movaIdEntrar() } catch { r = { bloqueio: 'Sem conexão para confirmar o login. Tente de novo.' } }
    if (!r) return // redirecionando ao login
    if ('bloqueio' in r) { root.render(<main className="auth-shell"><section className="auth-card"><p role="alert">{r.bloqueio}</p></section></main>); return }
    separarPorUsuario(r.id)
  }
  root.render(<React.StrictMode><ErrorBoundary><App /></ErrorBoundary></React.StrictMode>)
}
void iniciar()

// PWA: service worker só no build de produção, nunca em dev.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      // Sem service worker o app continua funcionando online; nada quebra.
    })
  })
}
