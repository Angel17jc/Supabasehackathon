import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { LogoMark, RichText } from '../components/Logo'
import { photoUrl, supabase } from '../lib/supabase'
import type { Contact, PublicCard } from '../lib/types'
import { age, emergencyNumber, whatsappUrl } from '../lib/utils'

const ES = {
  header: 'INFORMACIÓN MÉDICA DE EMERGENCIA',
  notified: 'Hemos avisado a su familia',
  notifying: 'Avisando a su familia…',
  geoShared: 'Ubicación compartida con su familia',
  geoPending: 'Permite la ubicación para que su familia sepa dónde está',
  geoDenied: 'Ubicación no compartida',
  retry: 'Compartir ubicación',
  call: 'Llamar a emergencias',
  blood: 'Sangre',
  years: 'años',
  allergies: 'Alergias',
  conditions: 'Enfermedades / condiciones',
  medications: 'Medicación habitual',
  notes: 'Notas',
  contacts: 'Contactos de emergencia',
  callContact: 'Llamar',
  waTitle: 'Avisa a su familia por WhatsApp',
  waTo: 'WhatsApp a',
  waHint: 'Se abre WhatsApp con un mensaje listo, con su ubicación. Solo tienes que pulsar enviar.',
  aiTitle: 'Asistente de primeros auxilios',
  aiSub: 'Dime qué está pasando y te guío paso a paso. Su familia ve esta conversación en vivo.',
  chips: 'Está inconsciente|No respira bien|Reacción alérgica|Tiene convulsiones|Sangra mucho|Está confundido/a',
  placeholder: 'Describe lo que ves…',
  send: 'Enviar',
  thinking: 'Pensando…',
  aiError: 'No pude conectar con el asistente. Llama a emergencias y sigue sus instrucciones.',
  disclaimer: 'La IA no sustituye a los servicios de emergencia. Ante la duda, llama.',
  translated: 'Traducido automáticamente con IA',
  original: 'Ver original',
  notFound: 'Esta ficha no existe o fue eliminada.',
}
type Labels = typeof ES
type CardText = Pick<PublicCard, 'allergies' | 'medications' | 'conditions' | 'notes'>
type Turn = { role: 'user' | 'assistant'; content: string }

export default function ScanPage({ slug }: { slug: string }) {
  const [card, setCard] = useState<PublicCard | null>(null)
  const [status, setStatus] = useState<'loading' | 'ok' | 'notfound'>('loading')
  const [scanId, setScanId] = useState<string | null>(null)
  const [geo, setGeo] = useState<'pending' | 'shared' | 'denied'>('pending')
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [tr, setTr] = useState<{ labels: Labels; card: CardText } | null>(null)
  const [showOriginal, setShowOriginal] = useState(false)
  const started = useRef(false)
  const chatEnd = useRef<HTMLDivElement>(null)
  const number = useMemo(emergencyNumber, [])

  const L: Labels = tr && !showOriginal ? { ...ES, ...tr.labels } : ES
  const text: CardText | null = card ? (tr && !showOriginal ? { ...card, ...tr.card } : card) : null

  function shareLocation(id: string) {
    if (!('geolocation' in navigator)) return setGeo('denied')
    setGeo('pending')
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        await supabase.rpc('set_scan_location', {
          p_scan_id: id,
          p_lat: pos.coords.latitude,
          p_lng: pos.coords.longitude,
          p_accuracy: pos.coords.accuracy,
        })
        setGeo('shared')
      },
      () => setGeo('denied'),
      { enableHighAccuracy: true, timeout: 20000 },
    )
  }

  useEffect(() => {
    if (started.current) return
    started.current = true
    ;(async () => {
      const { data } = await supabase.rpc('get_public_card', { p_slug: slug })
      const row = (data as PublicCard[] | null)?.[0]
      if (!row) return setStatus('notfound')
      setCard(row)
      setStatus('ok')

      // 1) registrar el escaneo -> alerta en vivo a la familia
      const key = `scan:${slug}`
      let id: string | null = null
      try {
        const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as { id: string; t: number } | null
        if (saved && Date.now() - saved.t < 30 * 60 * 1000) id = saved.id
      } catch {
        /* ignore */
      }
      if (!id) {
        const r = await supabase.rpc('register_scan', { p_slug: slug, p_user_agent: navigator.userAgent })
        if (!r.error && r.data) {
          id = r.data as string
          sessionStorage.setItem(key, JSON.stringify({ id, t: Date.now() }))
        }
      }
      if (id) {
        setScanId(id)
        shareLocation(id)
      }

      // 2) traducir la ficha si quien escanea no habla español
      const lang = navigator.language || 'en'
      if (!lang.toLowerCase().startsWith('es')) {
        const t = await supabase.functions.invoke('emergency-assist', {
          body: { action: 'translate', slug, lang, labels: ES },
        })
        if (!t.error && t.data?.labels) setTr(t.data)
      }
    })()
  }, [slug])

  useEffect(() => {
    if (turns.length === 0) return
    chatEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [turns, sending])

  async function send(message: string) {
    const msg = message.trim()
    if (!msg || sending || !scanId) return
    setTurns((t) => [...t, { role: 'user', content: msg }])
    setInput('')
    setSending(true)
    const { data, error } = await supabase.functions.invoke('emergency-assist', {
      body: { action: 'chat', slug, scan_id: scanId, message: msg, emergency_number: number },
    })
    const reply = !error && data?.reply ? (data.reply as string) : `${L.aiError} (${number})`
    setTurns((t) => [...t, { role: 'assistant', content: reply }])
    setSending(false)
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    send(input)
  }

  if (status === 'loading') return <div className="center muted">…</div>
  if (status === 'notfound' || !card || !text)
    return (
      <div className="center">
        <LogoMark size={48} />
        <p>{ES.notFound}</p>
      </div>
    )

  const photo = photoUrl(card.photo_path)
  const years = age(card.birth_year)
  const contacts = (card.contacts ?? []) as Contact[]
  const waText = (name: string) =>
    [
      `🚨 QR Vital: ${name ? `Hola ${name}. ` : ''}Estoy con ${card.full_name} y puede necesitar ayuda. He escaneado su QR de emergencia.`,
      coords
        ? `📍 Ubicación: https://maps.google.com/?q=${coords.lat},${coords.lng}`
        : '📍 Ubicación: aún no la tengo, te escribo enseguida.',
      `🩺 Su ficha médica: ${window.location.href}`,
    ].join('\n')

  return (
    <div className="scan">
      <header className="scan-header">
        <LogoMark size={28} />
        <span>{L.header}</span>
      </header>

      <div className="scan-body">
        <div className={`status ${scanId ? 'ok' : ''}`}>{scanId ? `✅ ${L.notified}` : `⏳ ${L.notifying}`}</div>
        <div className={`status small ${geo}`}>
          📍 {geo === 'shared' ? L.geoShared : geo === 'denied' ? L.geoDenied : L.geoPending}
          {geo === 'denied' && scanId && (
            <button className="link-btn inline" onClick={() => shareLocation(scanId)}>
              {L.retry}
            </button>
          )}
        </div>

        <a className="btn call" href={`tel:${number}`}>
          📞 {L.call} · {number}
        </a>

        {contacts.some((c) => c.phone) && (
          <section className="wa-box">
            <h2>📲 {L.waTitle}</h2>
            <div className="wa-buttons">
              {contacts
                .filter((c) => c.phone)
                .map((c, i) => (
                  <a key={i} className="btn wa" href={whatsappUrl(c.phone, waText(c.name))} target="_blank" rel="noreferrer">
                    {L.waTo} {c.name || c.phone}
                    {c.relation && <small> · {c.relation}</small>}
                  </a>
                ))}
            </div>
            <p className="muted small">{L.waHint}</p>
          </section>
        )}

        {tr && (
          <button className="link-btn" onClick={() => setShowOriginal((v) => !v)}>
            🌐 {showOriginal ? ES.translated : `${L.translated} · ${L.original}`}
          </button>
        )}

        <section className="person">
          {photo ? <img className="person-photo" src={photo} alt="" /> : <div className="person-photo ph">{card.full_name[0]}</div>}
          <div>
            <h1>{card.full_name}</h1>
            <div className="person-meta">
              {years && (
                <span>
                  {years} {L.years}
                </span>
              )}
              {card.blood_type && (
                <span className="blood">
                  🩸 {L.blood} {card.blood_type}
                </span>
              )}
            </div>
          </div>
        </section>

        {text.allergies && (
          <section className="info danger">
            <h2>⚠️ {L.allergies}</h2>
            <p>{text.allergies}</p>
          </section>
        )}
        {text.conditions && (
          <section className="info">
            <h2>🩺 {L.conditions}</h2>
            <p>{text.conditions}</p>
          </section>
        )}
        {text.medications && (
          <section className="info">
            <h2>💊 {L.medications}</h2>
            <p>{text.medications}</p>
          </section>
        )}
        {text.notes && (
          <section className="info">
            <h2>📝 {L.notes}</h2>
            <p>{text.notes}</p>
          </section>
        )}

        {contacts.length > 0 && (
          <section className="info">
            <h2>📞 {L.contacts}</h2>
            {contacts.map((c, i) => (
              <div className="contact" key={i}>
                <div>
                  <strong>{c.name}</strong> <small className="muted">{c.relation}</small>
                  <div className="muted small">{c.phone}</div>
                </div>
                {c.phone && (
                  <a className="btn small primary" href={`tel:${c.phone.replace(/[^0-9+]/g, '')}`}>
                    {L.callContact}
                  </a>
                )}
              </div>
            ))}
          </section>
        )}

        <section className="assistant">
          <h2>🤖 {L.aiTitle}</h2>
          <p className="muted small">{L.aiSub}</p>
          <div className="chips">
            {L.chips.split('|').map((c) => (
              <button key={c} className="chip" disabled={!scanId || sending} onClick={() => send(c)}>
                {c}
              </button>
            ))}
          </div>
          <div className="feed">
            {turns.map((t, i) => (
              <div key={i} className={`bubble ${t.role === 'assistant' ? 'ai' : 'user'}`}>
                <RichText text={t.content} />
              </div>
            ))}
            {sending && <div className="bubble ai typing">{L.thinking}</div>}
            <div ref={chatEnd} />
          </div>
          <form className="chat-input" onSubmit={onSubmit}>
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={L.placeholder} disabled={!scanId} />
            <button className="btn primary" disabled={!scanId || sending || !input.trim()}>
              {L.send}
            </button>
          </form>
          <p className="muted small">{L.disclaimer}</p>
        </section>
      </div>
    </div>
  )
}
