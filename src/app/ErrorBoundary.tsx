import React from 'react'

// Tela de recuperação: erro de renderização não vira tela branca nem expõe
// detalhe técnico/dado do usuário. Recarregar preserva dados locais salvos.
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { /* sem log de dado pessoal; detalhe fica no console do aparelho */ }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main style={{ padding: 24, maxWidth: 560, margin: '40px auto', fontFamily: 'system-ui, sans-serif' }}>
        <h1>Algo travou nesta tela</h1>
        <p>Seus dados salvos neste aparelho não foram apagados. Recarregue para continuar.</p>
        <button type="button" onClick={() => window.location.reload()}
          style={{ minHeight: 44, padding: '10px 18px', borderRadius: 10, border: 0, background: '#111', color: '#fff', font: 'inherit' }}>
          Recarregar o MOVA Flow
        </button>
      </main>
    )
  }
}
