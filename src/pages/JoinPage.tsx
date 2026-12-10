import { useState } from 'react'
import { Logo } from '../components/Logo'
import { navigate } from '../lib/router'
import { ensureSession, errorMessage, supabase } from '../lib/supabase'

/** Un familiar abre el link de invitación y empieza a recibir las alertas de esa ficha. */
export default function JoinPage({ token }: { token: string }) {
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function join() {
    setJoining(true)
    setError(null)
    try {
      await ensureSession()
      const { error: rpcError } = await supabase.rpc('join_card', { p_token: token })
      if (rpcError) throw rpcError
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        await Notification.requestPermission()
      }
      navigate('/panel')
    } catch (err) {
      const msg = errorMessage(err)
      setError(msg.includes('invalid_token') ? 'Este enlace no es válido o la ficha fue eliminada.' : msg)
      setJoining(false)
    }
  }

  return (
    <div className="page">
      <header className="topbar container">
        <Logo />
      </header>
      <main className="container narrow">
        <div className="join-card">
          <div className="join-icon">👨‍👩‍👧</div>
          <h1>Te invitaron a un panel familiar</h1>
          <p className="lead">
            Si alguien escanea la ficha de emergencia de tu familiar, recibirás la <b>alerta en vivo</b>, la{' '}
            <b>ubicación</b> y la <b>conversación con la IA</b>.
          </p>
          <button className="btn primary big full" onClick={join} disabled={joining}>
            {joining ? 'Uniéndote…' : 'Unirme y recibir alertas'}
          </button>
          {error && <p className="error">⚠️ {error}</p>}
          <p className="muted small">Sin registro. Deja el panel abierto o activa los avisos para enterarte al instante.</p>
        </div>
      </main>
    </div>
  )
}
