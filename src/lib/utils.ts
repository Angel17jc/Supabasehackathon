import QRCode from 'qrcode'
import type { Card } from './types'

export function cardUrl(slug: string) {
  return `${window.location.origin}/e/${slug}`
}

export function joinUrl(token: string) {
  return `${window.location.origin}/unirse/${token}`
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export function qrDataUrl(text: string, width = 512) {
  return QRCode.toDataURL(text, { width, margin: 1, color: { dark: '#111827', light: '#ffffff' } })
}

export function age(birthYear: number | null | undefined) {
  return birthYear ? new Date().getFullYear() - birthYear : null
}

export function timeAgo(iso: string) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return `hace ${s} s`
  const m = Math.round(s / 60)
  if (m < 60) return `hace ${m} min`
  const h = Math.round(m / 60)
  if (h < 24) return `hace ${h} h`
  return new Date(iso).toLocaleDateString()
}

const EMERGENCY_BY_REGION: Record<string, string> = {
  US: '911', CA: '911', MX: '911', EC: '911', PA: '911', CR: '911', SV: '911', DO: '911',
  UY: '911', PY: '911', VE: '911', AR: '911', GT: '110', CO: '123', PE: '106', CL: '131',
  BR: '192', GB: '999', AU: '000', NZ: '111', JP: '119', KR: '119', CN: '120', IN: '112',
}

/** Número de emergencias según la región del navegador (o su zona horaria). */
export function emergencyNumber() {
  const region = (navigator.language.split('-')[1] ?? '').toUpperCase()
  if (EMERGENCY_BY_REGION[region]) return EMERGENCY_BY_REGION[region]
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  return tz.startsWith('America/') ? '911' : '112'
}

/** Reduce la foto antes de subirla a Storage. */
export async function resizeImage(file: File, max = 640): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo procesar la imagen'))), 'image/jpeg', 0.85),
  )
}

/** Sirena corta para la alerta familiar. */
export function siren() {
  try {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'square'
    osc.connect(gain)
    gain.connect(ctx.destination)
    gain.gain.setValueAtTime(0.12, ctx.currentTime)
    for (let i = 0; i < 8; i++) osc.frequency.setValueAtTime(i % 2 ? 660 : 960, ctx.currentTime + i * 0.22)
    osc.start()
    osc.stop(ctx.currentTime + 1.8)
  } catch {
    /* sin audio */
  }
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number) {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const test = line ? `${line} ${w}` : w
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line)
      line = w
    } else line = test
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) {
    lines.length = maxLines
    lines[maxLines - 1] += '…'
  }
  return lines
}

/** Genera un fondo de pantalla de bloqueo con el QR para descargar. */
export async function downloadWallpaper(card: Card) {
  const W = 1080
  const H = 2340
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  const grad = ctx.createLinearGradient(0, 0, 0, H)
  grad.addColorStop(0, '#881337')
  grad.addColorStop(1, '#0f172a')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, W, H)

  ctx.textAlign = 'center'
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 72px system-ui, sans-serif'
  ctx.fillText('EMERGENCIA', W / 2, 880)
  ctx.font = '42px system-ui, sans-serif'
  ctx.fillStyle = '#fecdd3'
  ctx.fillText('Escanea si necesito ayuda', W / 2, 950)

  const qr = document.createElement('canvas')
  await QRCode.toCanvas(qr, cardUrl(card.slug), { width: 560, margin: 1 })
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.roundRect(W / 2 - 320, 1010, 640, 640, 48)
  ctx.fill()
  ctx.drawImage(qr, W / 2 - 280, 1050, 560, 560)

  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 60px system-ui, sans-serif'
  ctx.fillText(card.full_name, W / 2, 1780)

  ctx.font = '40px system-ui, sans-serif'
  ctx.fillStyle = '#e2e8f0'
  const info = [
    card.blood_type && `Sangre ${card.blood_type}`,
    card.allergies && `Alergias: ${card.allergies}`,
  ]
    .filter(Boolean)
    .join(' · ')
  wrapText(ctx, info, 900, 3).forEach((l, i) => ctx.fillText(l, W / 2, 1860 + i * 56))

  const a = document.createElement('a')
  a.href = canvas.toDataURL('image/png')
  a.download = `qr-vital-${card.full_name.replace(/\s+/g, '-').toLowerCase()}.png`
  a.click()
}

// ---------- WhatsApp: teléfonos en formato internacional ----------
const CALLING_BY_TZ: Record<string, string> = {
  'America/Guayaquil': '593', 'Pacific/Galapagos': '593', 'America/Bogota': '57', 'America/Lima': '51',
  'America/Mexico_City': '52', 'America/Monterrey': '52', 'America/Cancun': '52', 'America/Tijuana': '52',
  'America/Argentina/Buenos_Aires': '54', 'America/Santiago': '56', 'America/Caracas': '58', 'America/La_Paz': '591',
  'America/Asuncion': '595', 'America/Montevideo': '598', 'America/Costa_Rica': '506', 'America/Panama': '507',
  'America/Guatemala': '502', 'America/El_Salvador': '503', 'America/Tegucigalpa': '504', 'America/Managua': '505',
  'America/Santo_Domingo': '1', 'America/Havana': '53', 'America/Sao_Paulo': '55', 'Europe/Madrid': '34',
  'Atlantic/Canary': '34', 'America/New_York': '1', 'America/Chicago': '1', 'America/Denver': '1', 'America/Los_Angeles': '1',
}
const CALLING_BY_REGION: Record<string, string> = {
  EC: '593', CO: '57', PE: '51', MX: '52', AR: '54', CL: '56', VE: '58', BO: '591', PY: '595', UY: '598', CR: '506',
  PA: '507', GT: '502', SV: '503', HN: '504', NI: '505', DO: '1', CU: '53', BR: '55', ES: '34', US: '1', CA: '1',
}

export const COUNTRY_CODES = [
  ['593', '🇪🇨 Ecuador +593'], ['57', '🇨🇴 Colombia +57'], ['51', '🇵🇪 Perú +51'], ['52', '🇲🇽 México +52'],
  ['54', '🇦🇷 Argentina +54'], ['56', '🇨🇱 Chile +56'], ['58', '🇻🇪 Venezuela +58'], ['591', '🇧🇴 Bolivia +591'],
  ['595', '🇵🇾 Paraguay +595'], ['598', '🇺🇾 Uruguay +598'], ['506', '🇨🇷 Costa Rica +506'], ['507', '🇵🇦 Panamá +507'],
  ['502', '🇬🇹 Guatemala +502'], ['503', '🇸🇻 El Salvador +503'], ['504', '🇭🇳 Honduras +504'], ['505', '🇳🇮 Nicaragua +505'],
  ['53', '🇨🇺 Cuba +53'], ['55', '🇧🇷 Brasil +55'], ['34', '🇪🇸 España +34'], ['1', '🇺🇸 EE. UU. / Canadá / R. Dominicana +1'],
] as const

/** Código de país probable según la zona horaria (o el idioma) del navegador. */
export function detectCallingCode() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  if (CALLING_BY_TZ[tz]) return CALLING_BY_TZ[tz]
  const region = (navigator.language.split('-')[1] ?? '').toUpperCase()
  return CALLING_BY_REGION[region] ?? ''
}

/** 0979419446 + 593 -> +593979419446. Si ya es internacional (+ o 00) lo respeta. */
export function toInternational(phone: string, cc: string) {
  const raw = phone.trim()
  if (!raw) return ''
  const digits = raw.replace(/\D/g, '')
  if (!digits) return raw
  if (raw.startsWith('+')) return `+${digits}`
  if (digits.startsWith('00')) return `+${digits.slice(2)}`
  if (!cc) return raw
  if (digits.startsWith(cc) && digits.length > 10) return `+${digits}`
  return `+${cc}${digits.replace(/^0+/, '')}`
}

export function whatsappUrl(phone: string, text: string, cc = detectCallingCode()) {
  const number = toInternational(phone, cc).replace(/\D/g, '')
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`
}
