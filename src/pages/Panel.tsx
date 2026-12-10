import { useEffect, useMemo, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { Logo, RichText } from '../components/Logo'
import { Link } from '../lib/router'
import { errorMessage, photoUrl, supabase } from '../lib/supabase'
import type { Card, Message, Scan } from '../lib/types'
import { cardUrl, downloadWallpaper, qrDataUrl, siren, timeAgo } from '../lib/utils'

function CardTile({ card, onDeleted }: { card: Card; onDeleted: (id: string) => void }) {
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  const url = cardUrl(card.slug)
  const photo = photoUrl(card.photo_path)

  useEffect(() => {
    qrDataUrl(url).then(setQr)
  }, [url])

  async function remove() {
    if (!confirm(`¿Eliminar la ficha de ${card.full_name}?`)) return
    const { error } = await supabase.from('cards').delete().eq('id', card.id)
    if (error) alert(errorMessage(error))
    else onDeleted(card.id)
  }

  async function copy() {
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="tile">
      <div className="tile-head">
        {photo ? <img className="avatar" src={photo} alt="" /> : <div className="avatar ph">{card.full_name[0]}</div>}
        <div>
          <strong>{card.full_name}</strong>
          <small className="muted">
            {[card.blood_type && `🩸 ${card.blood_type}`, card.allergies && `⚠️ ${card.allergies}`].filter(Boolean).join(' · ') ||
              'Ficha creada'}
          </small>
        </div>
      </div>
      {qr && <img className="qr" src={qr} alt={`QR de emergencia de ${card.full_name}`} />}
      <div className="tile-actions">
        <a className="btn small primary" href={url} target="_blank" rel="noreferrer">
          🧪 Probar escaneo
        </a>
        <button className="btn small" onClick={() => downloadWallpaper(card)}>
          📱 Fondo de pantalla
        </button>
        <a className="btn small" href={qr} download={`qr-${card.slug}.png`}>
          ⬇️ QR
        </a>
        <button className="btn small" onClick={copy}>
          {copied ? '✅ Copiado' : '🔗 Link'}
        </button>
        <button className="btn small danger" onClick={remove}>
          Eliminar
        </button>
      </div>
    </div>
  )
}

export default function Panel() {
  const [cards, setCards] = useState<Card[]>([])
  const [scans, setScans] = useState<Scan[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [live, setLive] = useState(false)
  const [notifPerm, setNotifPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'denied')
  const [, tick] = useState(0)
  const cardsRef = useRef<Card[]>([])
  cardsRef.current = cards

  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 5000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    let channel: RealtimeChannel | null = null
    let cancelled = false

    function alertFamily(scan: Scan) {
      const name = cardsRef.current.find((c) => c.id === scan.card_id)?.full_name ?? 'tu familiar'
      siren()
      navigator.vibrate?.([400, 150, 400, 150, 400])
      const original = document.title
      document.title = `🚨 ¡ALERTA! Ficha de ${name} escaneada`
      setTimeout(() => (document.title = original), 15000)
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification('🚨 QR Vital: ficha escaneada', { body: `Alguien acaba de escanear la ficha de ${name}.` })
      }
    }

    ;(async () => {
      const { data } = await supabase.auth.getSession()
      if (!data.session) {
        setLoading(false)
        return
      }
      const [c, s, m] = await Promise.all([
        supabase.from('cards').select('*').order('created_at', { ascending: false }),
        supabase.from('scans').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('messages').select('*').order('id', { ascending: true }).limit(1000),
      ])
      if (cancelled) return
      setCards((c.data as Card[]) ?? [])
      setScans((s.data as Scan[]) ?? [])
      setMessages((m.data as Message[]) ?? [])
      setLoading(false)

      channel = supabase
        .channel('family-alerts')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'scans' }, (p) => {
          const scan = p.new as Scan
          setScans((prev) => [scan, ...prev.filter((x) => x.id !== scan.id)])
          setSelected(scan.id)
          alertFamily(scan)
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'scans' }, (p) => {
          const scan = p.new as Scan
          setScans((prev) => prev.map((x) => (x.id === scan.id ? scan : x)))
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => {
          const msg = p.new as Message
          setMessages((prev) => (prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]))
        })
        .subscribe((status) => setLive(status === 'SUBSCRIBED'))
    })()

    return () => {
      cancelled = true
      if (channel) supabase.removeChannel(channel)
    }
  }, [])

  const active = scans.find((s) => s.id === selected) ?? scans[0]
  const activeMsgs = useMemo(() => messages.filter((m) => m.scan_id === active?.id), [messages, active?.id])
  const cardName = (id: string) => cards.find((c) => c.id === id)?.full_name ?? 'tu familiar'
  const isRecent = (s: Scan) => Date.now() - new Date(s.created_at).getTime() < 10 * 60 * 1000

  async function askNotifications() {
    if (typeof Notification === 'undefined') return
    setNotifPerm(await Notification.requestPermission())
  }

  if (loading) return <div className="center muted">Cargando…</div>

  return (
    <div className="page">
      <header className="topbar container">
        <Logo />
        <div className="topbar-right">
          <span className={`live-dot ${live ? 'on' : ''}`}>{live ? 'En vivo' : 'Conectando…'}</span>
          {notifPerm !== 'granted' && (
            <button className="btn small ghost" onClick={askNotifications}>
              🔔 Activar avisos
            </button>
          )}
        </div>
      </header>

      <main className="container panel">
        <section className="alerts">
          <h1>Panel familiar</h1>
          {active ? (
            <div className={`alert-box ${isRecent(active) ? 'hot' : ''}`}>
              <div className="alert-head">
                <span className="siren-icon">🚨</span>
                <div>
                  <h2>La ficha de {cardName(active.card_id)} fue escaneada</h2>
                  <p className="muted">
                    {timeAgo(active.created_at)} · {new Date(active.created_at).toLocaleTimeString()}
                  </p>
                </div>
              </div>

              {active.lat != null && active.lng != null ? (
                <div className="map-wrap">
                  <iframe
                    className="map"
                    title="Ubicación del escaneo"
                    src={`https://www.openstreetmap.org/export/embed.html?bbox=${active.lng - 0.004}%2C${active.lat - 0.003}%2C${active.lng + 0.004}%2C${active.lat + 0.003}&layer=mapnik&marker=${active.lat}%2C${active.lng}`}
                  />
                  <a className="btn small" href={`https://www.google.com/maps?q=${active.lat},${active.lng}`} target="_blank" rel="noreferrer">
                    📍 Abrir en Google Maps {active.accuracy ? `(±${Math.round(active.accuracy)} m)` : ''}
                  </a>
                </div>
              ) : (
                <div className="map-empty">📍 Esperando la ubicación de quien escaneó…</div>
              )}

              <h3>💬 Conversación en vivo con quien la escaneó</h3>
              <div className="feed">
                {activeMsgs.length === 0 && <p className="muted">Aún no han escrito al asistente.</p>}
                {activeMsgs.map((m) => (
                  <div key={m.id} className={`bubble ${m.role === 'assistant' ? 'ai' : 'user'}`}>
                    <b>{m.role === 'assistant' ? '🤖 Asistente IA' : '🧍 Quien ayuda'}</b>
                    <RichText text={m.content} />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="alert-box calm">
              <h2>✅ Todo tranquilo</h2>
              <p className="muted">
                Deja esta pantalla abierta. Si alguien escanea una ficha, aquí verás la alerta, la ubicación y la
                conversación en tiempo real. Pruébalo con el botón <b>🧪 Probar escaneo</b> o escaneando el QR con otro móvil.
              </p>
            </div>
          )}

          {scans.length > 1 && (
            <div className="history">
              <h3>Historial de escaneos</h3>
              {scans.map((s) => (
                <button key={s.id} className={`history-item ${s.id === active?.id ? 'sel' : ''}`} onClick={() => setSelected(s.id)}>
                  <span>🚨 {cardName(s.card_id)}</span>
                  <small>{timeAgo(s.created_at)}</small>
                </button>
              ))}
            </div>
          )}
        </section>

        <aside className="cards">
          <div className="cards-head">
            <h2>Mis fichas</h2>
            <Link to="/crear" className="btn small primary">
              + Nueva
            </Link>
          </div>
          {cards.length === 0 && (
            <div className="tile empty">
              <p>Aún no tienes fichas en este dispositivo.</p>
              <Link to="/crear" className="btn primary">
                Crear la primera
              </Link>
            </div>
          )}
          {cards.map((c) => (
            <CardTile key={c.id} card={c} onDeleted={(id) => setCards((prev) => prev.filter((x) => x.id !== id))} />
          ))}
        </aside>
      </main>
    </div>
  )
}
