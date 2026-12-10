export type Contact = { name: string; relation: string; phone: string }

export type Card = {
  id: string
  owner_id: string
  family_token: string
  slug: string
  full_name: string
  birth_year: number | null
  blood_type: string | null
  allergies: string | null
  medications: string | null
  conditions: string | null
  notes: string | null
  contacts: Contact[]
  photo_path: string | null
  created_at: string
}

export type PublicCard = Omit<Card, 'id' | 'owner_id' | 'family_token' | 'slug' | 'created_at'>

export type Scan = {
  id: string
  card_id: string
  lat: number | null
  lng: number | null
  accuracy: number | null
  user_agent: string | null
  created_at: string
}

export type Message = {
  id: number
  scan_id: string
  card_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
}
