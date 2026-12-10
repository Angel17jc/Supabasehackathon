import { useEffect, useState } from 'react'
import { Logo } from '../components/Logo'
import { Link } from '../lib/router'
import { supabase } from '../lib/supabase'

const DEMO = [
  { kind: 'user', text: 'Se desmayó en la calle y está sudando mucho' },
  {
    kind: 'ai',
    text: '1. Llama al 911 ahora.\n2. María es diabética tipo 1: puede ser una bajada de azúcar.\n3. Ponla de lado y no le des nada por la boca mientras no esté consciente.',
  },
  { kind: 'user', text: 'Ya abrió los ojos y me habla' },
  { kind: 'ai', text: 'Si puede tragar, dale algo con azúcar (zumo). Es alérgica a la penicilina: díselo a los sanitarios.' },
] as const

function DemoPhone() {
  const [step, setStep] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setStep((s) => (s + 1) % (DEMO.length + 3)), 1600)
    return () => clearInterval(t)
  }, [])

  return (
    <div className="phone" aria-label="Ejemplo de alerta familiar">
      <div className="phone-notch" />
      <div className="phone-screen">
        <div className="demo-alert">
          <span className="siren-dot" />
          <div>
            <strong>🚨 La ficha de Mamá fue escaneada</strong>
            <small>hace 4 s · 📍 ubicación recibida</small>
          </div>
        </div>
        <div className="demo-map">
          <span className="pin">📍</span>
        </div>
        <div className="demo-chat">
          {DEMO.slice(0, Math.min(step, DEMO.length)).map((m, i) => (
            <div key={i} className={`bubble ${m.kind}`}>
              {m.kind === 'ai' && <b>🤖 Asistente IA</b>}
              {m.text}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function Home() {
  const [hasSession, setHasSession] = useState(false)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setHasSession(Boolean(data.session)))
  }, [])

  return (
    <div className="home">
      <header className="topbar container">
        <Logo />
        {hasSession && (
          <Link to="/panel" className="btn ghost">
            Mi panel familiar
          </Link>
        )}
      </header>

      <section className="hero container">
        <div className="hero-text">
          <span className="pill">🚑 Ficha médica · IA de primeros auxilios · Alerta en vivo</span>
          <h1>
            Un QR de emergencia que <em>avisa a tu familia</em> en cuanto alguien lo escanea.
          </h1>
          <p className="lead">
            Crea la ficha médica de quien quieres: alergias, medicación y contactos. Quien la escanee recibe
            guía de primeros auxilios con IA, y tú ves la alerta, la ubicación y la conversación en tiempo real.
          </p>
          <div className="cta">
            <Link to="/crear" className="btn primary big">
              Crear ficha gratis · sin registro
            </Link>
          </div>
          <small className="muted">1 minuto. Funciona en cualquier móvil, sin instalar nada.</small>
        </div>
        <DemoPhone />
      </section>

      <section className="steps container">
        <div className="step">
          <span>1</span>
          <h3>Crea la ficha</h3>
          <p>Grupo sanguíneo, alergias, medicación, enfermedades y contactos de emergencia.</p>
        </div>
        <div className="step">
          <span>2</span>
          <h3>Lleva el QR</h3>
          <p>Como fondo de pantalla de bloqueo, en la cartera, el llavero o la mochila de tu hijo.</p>
        </div>
        <div className="step">
          <span>3</span>
          <h3>Si alguien lo escanea</h3>
          <p>Ve la info clave, la IA le guía paso a paso y tu familia recibe la alerta con ubicación al instante.</p>
        </div>
      </section>

      <section className="why container">
        <h2>En una emergencia, quien ayuda no sabe nada de ti.</h2>
        <p>
          Ni tus alergias, ni tu medicación, ni a quién llamar. Y tu familia se entera horas después. QR Vital
          conecta los tres momentos clave: <b>la información</b>, <b>la ayuda</b> y <b>el aviso</b>.
        </p>
      </section>

      <footer className="footer container">
        Hecho con Supabase (Auth, Database, Storage, Realtime y Edge Functions) + Gemini · Builder Day
      </footer>
    </div>
  )
}
