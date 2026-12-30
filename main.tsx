import { createRoot } from 'react-dom/client'
import { RefreshCw, ArrowRight } from 'lucide-react'
import { ErrorBoundary } from './cronograma/src/components/ErrorBoundary'
import { useAuth } from './cronograma/src/hooks/useAuth'
import './style.css'
import { Gate } from './panel'
function Root() {
  const { authReady, user, signInWithGoogle, isSigningIn, authError } =
    useAuth()
  if (!authReady) return <div className="empty">Abrindo MF Obras…</div>
  if (!user)
    return (
      <main className="entry">
        <section>
          <img src="/icon.svg" width="56" alt="" />
          <small>MF REFORMAS</small>
          <h1>MF Obras</h1>
          <p>
            Propostas, cronogramas e pagamentos das suas obras em um só lugar.
          </p>
          <button disabled={isSigningIn} onClick={signInWithGoogle}>
            {isSigningIn ? <RefreshCw size={20} /> : <span>G</span>}
            {isSigningIn ? 'Conectando…' : 'Entrar com Google'}
          </button>
          {authError && <div role="alert">{authError}</div>}
          <footer>Entre com a conta Google autorizada pelo titular.</footer>
        </section>
      </main>
    )
  return (
    <Gate key={user.uid} uid={user.uid} email={user.email || 'Conta Google'} />
  )
}
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <Root />
  </ErrorBoundary>,
)
