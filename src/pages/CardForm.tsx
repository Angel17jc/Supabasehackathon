import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Logo } from '../components/Logo'
import { Link, navigate } from '../lib/router'
import { ensureSession, errorMessage, photoUrl, supabase } from '../lib/supabase'
import type { Card, Contact } from '../lib/types'
import { COUNTRY_CODES, blobToBase64, detectCallingCode, resizeImage, toInternational } from '../lib/utils'

const BLOOD = ['', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']
const MAX_CONTACTS = 5

type Form = {
  full_name: string
  birth_year: string
  blood_type: string
  allergies: string
  medications: string
  conditions: string
  notes: string
  contacts: Contact[]
}
type TextField = 'full_name' | 'blood_type' | 'allergies' | 'medications' | 'conditions' | 'notes'

const emptyContact = (): Contact => ({ name: '', relation: '', phone: '' })

const EMPTY: Form = {
  full_name: '',
  birth_year: '',
  blood_type: '',
  allergies: '',
  medications: '',
  conditions: '',
  notes: '',
  contacts: [emptyContact(), emptyContact()],
}

const EXAMPLE: Form = {
  full_name: 'María González',
  birth_year: '1958',
  blood_type: 'A+',
  allergies: 'Penicilina (reacción grave)',
  medications: 'Insulina rápida y lenta, enalapril 10 mg',
  conditions: 'Diabetes tipo 1, hipertensión',
  notes: 'Lleva caramelos en el bolso. Usa gafas.',
  contacts: [
    { name: 'Carlos', relation: 'Hijo', phone: '600 123 456' },
    { name: 'Lucía', relation: 'Hija', phone: '600 654 321' },
  ],
}

type Extracted = Partial<Record<TextField, string>> & { birth_year?: number | null }

/** Añade lo que la IA leyó del informe sin borrar lo que ya escribió el usuario. */
function mergeExtracted(f: Form, x: Extracted): Form {
  const next = { ...f }
  for (const k of ['full_name', 'blood_type', 'allergies', 'conditions', 'medications', 'notes'] as const) {
    const v = (x[k] ?? '').trim()
    if (!v) continue
    const cur = next[k].trim()
    if (!cur) next[k] = v
    else if (k !== 'full_name' && k !== 'blood_type' && !cur.toLowerCase().includes(v.toLowerCase())) next[k] = `${cur}, ${v}`
  }
  if (x.birth_year && !next.birth_year) next.birth_year = String(x.birth_year)
  return next
}

export default function CardForm({ editId }: { editId?: string }) {
  const [form, setForm] = useState<Form>(EMPTY)
  const [photo, setPhoto] = useState<File | null>(null)
  const [currentPhoto, setCurrentPhoto] = useState<string | null>(null)
  const [loading, setLoading] = useState(Boolean(editId))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [readMsg, setReadMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [cc, setCc] = useState(() => detectCallingCode() || '593')
  const reportInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editId) return
    supabase
      .from('cards')
      .select('*')
      .eq('id', editId)
      .maybeSingle()
      .then(({ data }) => {
        const c = data as Card | null
        if (!c) {
          setError('No se encontró la ficha o no tienes permiso para editarla.')
        } else {
          const contacts = c.contacts?.length ? [...c.contacts] : []
          while (contacts.length < 2) contacts.push(emptyContact())
          setForm({
            full_name: c.full_name,
            birth_year: c.birth_year ? String(c.birth_year) : '',
            blood_type: c.blood_type ?? '',
            allergies: c.allergies ?? '',
            medications: c.medications ?? '',
            conditions: c.conditions ?? '',
            notes: c.notes ?? '',
            contacts,
          })
          setCurrentPhoto(photoUrl(c.photo_path))
        }
        setLoading(false)
      })
  }, [editId])

  const set = (k: Exclude<keyof Form, 'contacts'>) => (v: string) => setForm((f) => ({ ...f, [k]: v }))
  const setContact = (i: number, k: keyof Contact, v: string) =>
    setForm((f) => ({ ...f, contacts: f.contacts.map((c, j) => (j === i ? { ...c, [k]: v } : c)) }))
  const addContact = () => setForm((f) => ({ ...f, contacts: [...f.contacts, emptyContact()] }))
  const removeContact = (i: number) =>
    setForm((f) => ({ ...f, contacts: f.contacts.length > 1 ? f.contacts.filter((_, j) => j !== i) : [emptyContact()] }))

  async function readReport(file: File) {
    setReading(true)
    setReadMsg(null)
    try {
      await ensureSession()
      let data: string
      let mime: string
      if (file.type === 'application/pdf') {
        if (file.size > 4 * 1024 * 1024) throw new Error('El PDF es demasiado grande (máximo 4 MB).')
        data = await blobToBase64(file)
        mime = 'application/pdf'
      } else {
        data = await blobToBase64(await resizeImage(file, 1600))
        mime = 'image/jpeg'
      }
      const { data: res, error: fnError } = await supabase.functions.invoke('emergency-assist', {
        body: { action: 'extract', data, mime },
      })
      if (fnError || !res || res.error) throw new Error('No pude leer el documento. Prueba con una foto más nítida.')
      const x = res as Extracted
      const found = (['full_name', 'blood_type', 'allergies', 'conditions', 'medications', 'notes'] as const).filter((k) =>
        (x[k] ?? '').trim(),
      ).length + (x.birth_year ? 1 : 0)
      if (!found) throw new Error('No encontré datos médicos en el documento.')
      setForm((f) => mergeExtracted(f, x))
      setReadMsg({ ok: true, text: `✅ La IA rellenó ${found} dato${found > 1 ? 's' : ''} del informe. Revísalos antes de guardar.` })
    } catch (err) {
      setReadMsg({ ok: false, text: `⚠️ ${errorMessage(err)}` })
    } finally {
      setReading(false)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!form.full_name.trim()) return setError('Escribe al menos el nombre.')
    setSaving(true)
    try {
      const session = await ensureSession()
      const clean = (s: string) => s.trim() || null
      const payload: Record<string, unknown> = {
        full_name: form.full_name.trim(),
        birth_year: form.birth_year ? Number(form.birth_year) : null,
        blood_type: clean(form.blood_type),
        allergies: clean(form.allergies),
        medications: clean(form.medications),
        conditions: clean(form.conditions),
        notes: clean(form.notes),
        // formato internacional (+593…) para que funcionen las llamadas y WhatsApp desde cualquier móvil
        contacts: form.contacts
          .filter((c) => c.name.trim() || c.phone.trim())
          .map((c) => ({ ...c, name: c.name.trim(), relation: c.relation.trim(), phone: toInternational(c.phone, cc) })),
      }
      if (photo) {
        const blob = await resizeImage(photo)
        const path = `${session.user.id}/${crypto.randomUUID()}.jpg`
        const up = await supabase.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' })
        if (up.error) throw up.error
        payload.photo_path = path
      }
      if (editId) {
        const { data, error: upError } = await supabase.from('cards').update(payload).eq('id', editId).select('id')
        if (upError) throw upError
        if (!data?.length) throw new Error('Solo quien creó la ficha puede editarla.')
      } else {
        const { error: insertError } = await supabase.from('cards').insert(payload)
        if (insertError) throw insertError
      }
      navigate('/panel')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="center muted">Cargando ficha…</div>

  return (
    <div className="page">
      <header className="topbar container">
        <Logo />
        {editId ? (
          <Link to="/panel" className="btn ghost">
            ← Volver al panel
          </Link>
        ) : (
          <button type="button" className="btn ghost" onClick={() => setForm(EXAMPLE)}>
            ✨ Rellenar ejemplo
          </button>
        )}
      </header>

      <form className="card-form container narrow" onSubmit={submit}>
        <h1>{editId ? 'Editar ficha' : 'Nueva ficha de emergencia'}</h1>
        <p className="muted">
          {editId ? (
            'Los cambios se ven al instante en el QR: no hace falta imprimirlo de nuevo.'
          ) : (
            <>
              Puede ser para ti, tu madre, tu hijo… <b>Tú recibirás las alertas</b> cuando alguien la escanee.
            </>
          )}
        </p>

        <div className="ai-fill">
          <div>
            <strong>📄 ¿Tienes un informe médico o una receta?</strong>
            <p className="muted small">
              Haz una foto (o sube un PDF) y la IA rellena la ficha por ti. El documento no se guarda.
            </p>
          </div>
          <button type="button" className="btn primary" onClick={() => reportInput.current?.click()} disabled={reading}>
            {reading ? '🤖 Leyendo…' : '📷 Subir informe'}
          </button>
          <input
            ref={reportInput}
            type="file"
            accept="image/*,application/pdf"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) readReport(f)
              e.target.value = ''
            }}
          />
        </div>
        {readMsg && <p className={readMsg.ok ? 'success' : 'error'}>{readMsg.text}</p>}

        <fieldset>
          <legend>👤 Persona</legend>
          <label>
            Nombre completo *
            <input value={form.full_name} onChange={(e) => set('full_name')(e.target.value)} placeholder="María González" />
          </label>
          <div className="row">
            <label>
              Año de nacimiento
              <input
                type="number"
                min={1900}
                max={new Date().getFullYear()}
                value={form.birth_year}
                onChange={(e) => set('birth_year')(e.target.value)}
                placeholder="1958"
              />
            </label>
            <label>
              Grupo sanguíneo
              <select value={form.blood_type} onChange={(e) => set('blood_type')(e.target.value)}>
                {BLOOD.map((b) => (
                  <option key={b} value={b}>
                    {b || 'No sé'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            {currentPhoto ? 'Cambiar foto' : 'Foto (para que la reconozcan)'}
            <div className="photo-row">
              {currentPhoto && !photo && <img className="avatar" src={currentPhoto} alt="" />}
              <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
            </div>
          </label>
        </fieldset>

        <fieldset>
          <legend>🩺 Información médica</legend>
          <label>
            Alergias
            <input value={form.allergies} onChange={(e) => set('allergies')(e.target.value)} placeholder="Penicilina, frutos secos…" />
          </label>
          <label>
            Enfermedades / condiciones
            <input value={form.conditions} onChange={(e) => set('conditions')(e.target.value)} placeholder="Diabetes, epilepsia, asma…" />
          </label>
          <label>
            Medicación habitual
            <input value={form.medications} onChange={(e) => set('medications')(e.target.value)} placeholder="Insulina, anticoagulantes…" />
          </label>
          <label>
            Notas para quien ayude
            <textarea value={form.notes} onChange={(e) => set('notes')(e.target.value)} rows={2} placeholder="Lleva un autoinyector en la mochila…" />
          </label>
        </fieldset>

        <fieldset>
          <legend>📞 Contactos de emergencia</legend>
          <p className="muted small">
            Quien te encuentre podrá llamarlos o avisarles por WhatsApp con un toque, y la IA se los recordará.
          </p>
          <label className="cc-label">
            País de los teléfonos
            <select value={cc} onChange={(e) => setCc(e.target.value)}>
              {COUNTRY_CODES.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {form.contacts.map((c, i) => (
            <div className="contact-row" key={i}>
              <input value={c.name} onChange={(e) => setContact(i, 'name', e.target.value)} placeholder="Nombre" />
              <input value={c.relation} onChange={(e) => setContact(i, 'relation', e.target.value)} placeholder="Relación" />
              <input value={c.phone} onChange={(e) => setContact(i, 'phone', e.target.value)} placeholder="Teléfono" inputMode="tel" />
              <button type="button" className="icon-btn" onClick={() => removeContact(i)} aria-label="Quitar contacto">
                ✕
              </button>
            </div>
          ))}
          {form.contacts.length < MAX_CONTACTS && (
            <button type="button" className="btn small ghost add-contact" onClick={addContact}>
              + Añadir contacto
            </button>
          )}
        </fieldset>

        <p className="muted small">
          🔒 Esta información solo la ve quien escanee el QR y los familiares que invites. Nadie puede listar ni buscar fichas.
        </p>
        {error && <p className="error">⚠️ {error}</p>}
        <button className="btn primary big full" disabled={saving}>
          {saving ? 'Guardando…' : editId ? 'Guardar cambios' : 'Crear ficha y generar QR'}
        </button>
      </form>
    </div>
  )
}
