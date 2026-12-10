import { Link } from '../lib/router'

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#e11d48" />
      <rect x="26" y="12" width="12" height="40" rx="3" fill="#fff" />
      <rect x="12" y="26" width="40" height="12" rx="3" fill="#fff" />
    </svg>
  )
}

export function Logo() {
  return (
    <Link to="/" className="logo">
      <LogoMark />
      <span>
        QR <b>Vital</b>
      </span>
    </Link>
  )
}

/** Convierte **negritas** y saltos de línea del texto de la IA. */
export function RichText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return (
    <span className="rich">
      {parts.map((p, i) =>
        p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>,
      )}
    </span>
  )
}
