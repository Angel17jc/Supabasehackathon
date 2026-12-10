import { useState, type FormEvent } from 'react'
import { Logo } from '../components/Logo'
import { navigate } from '../lib/router'
import { ensureSession, errorMessage, supabase } from '../lib/supabase'
import type { Contact } from '../lib/types'
import { resizeImage } from '../lib/utils'

const BLOOD = ['', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']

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

const EMPTY: Form = {
  full_name: '',
  birth_year: '',
  blood_type: '',
  allergies: '',
  medications: '',
  conditions: '',
  notes: '',
  contacts: [
    { name: '', relation: '', phone: '' },
    { name: '', relation: '', phone: '' },
  ],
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

export default function CreateCard() {
  const [form, setForm] = useState<Form>(EMPTY)
  const [photo, setPhoto] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = (k: keyof Omit<Form, 'contacts'>) => (v: string) => setForm((f) => ({ ...f, [k]: v }))
  const setContact = (i: number, k: keyof Contact, v: string) =>
    setForm((f) => ({ ...f, contacts: f.contacts.map((c, j) => (j === i ? { ...c, [k]: v } : c)) }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!form.full_name.trim()) return setError('Escribe al menos el nombre.')
    setSaving(true)
    try {
      const session = await ensureSession()
      let photo_path: string | null = null
      if (photo) {
        const blob = await resizeImage(photo)
        const path = `${session.user.id}/${crypto.randomUUID()}.jpg`
        const up = await supabase.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' })
        if (up.error) throw up.error
        photo_path = path
      }
      const clean = (s: string) => s.trim() || null
      const { error: insertError } = await supabase.from('cards').insert({
        full_name: form.full_name.trim(),
        birth_year: form.birth_year ? Number(form.birth_year) : null,
        blood_type: clean(form.blood_type),
        allergies: clean(form.allergies),
        medications: clean(form.medications),
        conditions: clean(form.conditions),
        notes: clean(form.notes),
        contacts: form.contacts.filter((c) => c.name.trim() || c.phone.trim()),
        photo_path,
      })
      if (insertError) throw insertError
      navigate('/panel')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page">
      <header className="topbar container">
        <Logo />
        <button type="button" className="btn ghost" onClick={() => setForm(EXAMPLE)}>
          ✨ Rellenar ejemplo
        </button>
      </header>

      <form className="card-form container narrow" onSubmit={submit}>
        <h1>Nueva ficha de emergencia</h1>
        <p className="muted">
          Puede ser para ti, tu madre, tu hijo… <b>Tú recibirás las alertas</b> cuando alguien la escanee.
        </p>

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
            Foto (para que la reconozcan)
            <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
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
          {form.contacts.map((c, i) => (
            <div className="row three" key={i}>
              <input value={c.name} onChange={(e) => setContact(i, 'name', e.target.value)} placeholder="Nombre" />
              <input value={c.relation} onChange={(e) => setContact(i, 'relation', e.target.value)} placeholder="Relación" />
              <input value={c.phone} onChange={(e) => setContact(i, 'phone', e.target.value)} placeholder="Teléfono" inputMode="tel" />
            </div>
          ))}
        </fieldset>

        <p className="muted small">
          🔒 Esta información solo la ve quien escanee el QR. Nadie puede listar ni buscar fichas.
        </p>
        {error && <p className="error">⚠️ {error}</p>}
        <button className="btn primary big full" disabled={saving}>
          {saving ? 'Creando…' : 'Crear ficha y generar QR'}
        </button>
      </form>
    </div>
  )
}
