// Supabase Edge Function: emergency-assist
//
// action "chat":      asistente de primeros auxilios con Gemini que conoce la ficha médica.
//                     Guarda la conversación en `messages` -> la familia la ve en vivo (Realtime).
// action "translate": traduce la ficha y la interfaz al idioma de quien escanea.
//
// Deploy:  npx supabase functions deploy emergency-assist --no-verify-jwt --project-ref <ref>
// Secret:  GEMINI_API_KEY (Dashboard > Edge Functions > Secrets). Opcional: GEMINI_MODEL
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
// Si un modelo está saturado (429/503) o tarda demasiado, se prueba el siguiente.
const GEMINI_MODELS = (Deno.env.get("GEMINI_MODELS") ??
  "gemini-2.5-flash,gemini-flash-lite-latest,gemini-3.5-flash-lite,gemini-flash-latest")
  .split(",").map((m) => m.trim()).filter(Boolean);
const ATTEMPT_TIMEOUT_MS = 12000;
const MAX_MESSAGES_PER_SCAN = 30;
const CHAT_WINDOW_MS = 3 * 60 * 60 * 1000; // se puede chatear hasta 3 h después del escaneo

function serviceKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keys) {
    try {
      const parsed = JSON.parse(keys) as Record<string, string>;
      return parsed.default ?? Object.values(parsed)[0];
    } catch { /* ignore */ }
  }
  throw new Error("missing_service_key");
}

const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey(), {
  auth: { persistSession: false },
});

type Contact = { name?: string; relation?: string; phone?: string };
type Card = {
  id: string;
  full_name: string;
  birth_year: number | null;
  blood_type: string | null;
  allergies: string | null;
  medications: string | null;
  conditions: string | null;
  notes: string | null;
  contacts: Contact[] | null;
};
type Turn = { role: "user" | "assistant"; content: string };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function systemPrompt(card: Card, emergencyNumber: string) {
  const age = card.birth_year ? `${new Date().getFullYear() - card.birth_year} años` : "no indicada";
  const contacts = (card.contacts ?? [])
    .filter((c) => c.name || c.phone)
    .map((c) => `${c.name ?? ""} (${c.relation ?? "contacto"}) ${c.phone ?? ""}`.trim())
    .join("; ") || "ninguno";

  return `Eres el asistente de primeros auxilios de "QR Vital". Hablas con un TESTIGO que acaba de escanear el QR de emergencia de una persona que puede necesitar ayuda. La familia ya ha sido avisada y está leyendo esta conversación en tiempo real.

FICHA MÉDICA (escrita por la familia):
- Nombre: ${card.full_name}
- Edad: ${age}
- Grupo sanguíneo: ${card.blood_type || "no indicado"}
- Alergias: ${card.allergies || "no indicadas"}
- Enfermedades / condiciones: ${card.conditions || "no indicadas"}
- Medicación habitual: ${card.medications || "no indicada"}
- Notas: ${card.notes || "ninguna"}
- Contactos de emergencia: ${contacts}
Número de emergencias local: ${emergencyNumber}

REGLAS:
1. Responde SIEMPRE en el mismo idioma que use el testigo.
2. Si hay cualquier signo de gravedad (inconsciencia, no respira o respira mal, dolor en el pecho, convulsiones, sangrado abundante, reacción alérgica grave, confusión súbita), tu primera frase es: "Llama al ${emergencyNumber} ahora" (o que lo haga alguien cercano).
3. Usa la ficha: menciona de forma explícita lo relevante para la situación (p. ej. diabetes -> posible bajada de azúcar; alergias -> díselo a los sanitarios; anticoagulantes -> riesgo de sangrado).
4. Pasos cortos y numerados (máximo 5), frases simples, sin tecnicismos. Menos de 110 palabras.
5. No hagas diagnósticos seguros: usa "puede ser". No inventes datos que no estén en la ficha.
6. No recomiendes medicamentos fuera de la ficha, salvo protocolos estándar de primeros auxilios (p. ej. su propio autoinyector de adrenalina; algo con azúcar si es diabético, está consciente y puede tragar).
7. Si te preguntan algo ajeno a la emergencia, redirige con amabilidad.
8. Si ayuda, sugiere llamar a un contacto de emergencia de la ficha.`;
}

async function gemini(
  turns: Turn[],
  opts: { system?: string; json?: boolean; contents?: unknown[]; timeoutMs?: number } = {},
) {
  if (!GEMINI_API_KEY) throw new Error("missing_gemini_key");
  const body = JSON.stringify({
    ...(opts.system ? { systemInstruction: { parts: [{ text: opts.system }] } } : {}),
    contents: opts.contents ?? turns.map((t) => ({
      role: t.role === "assistant" ? "model" : "user",
      parts: [{ text: t.content }],
    })),
    generationConfig: {
      temperature: 0.3,
      maxOutputTokens: 2048,
      ...(opts.json ? { responseMimeType: "application/json" } : {}),
    },
  });

  const errors: string[] = [];
  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
          body,
          signal: AbortSignal.timeout(opts.timeoutMs ?? ATTEMPT_TIMEOUT_MS),
        },
      );
      if (!res.ok) {
        errors.push(`${model}:${res.status}`);
        continue; // saturado o no disponible -> siguiente modelo
      }
      const data = await res.json();
      const text = (data?.candidates?.[0]?.content?.parts ?? [])
        .map((p: { text?: string }) => p.text ?? "")
        .join("")
        .trim();
      if (text) return text;
      errors.push(`${model}:empty`);
    } catch (err) {
      errors.push(`${model}:${err instanceof Error ? err.name : "error"}`);
    }
  }
  throw new Error(`gemini_all_failed ${errors.join(" ")}`);
}

async function loadCard(slug: string): Promise<Card | null> {
  const { data } = await admin
    .from("cards")
    .select("id, full_name, birth_year, blood_type, allergies, medications, conditions, notes, contacts")
    .eq("slug", slug)
    .maybeSingle();
  return (data as Card | null) ?? null;
}

async function handleChat(body: Record<string, unknown>, card: Card) {
  const scanId = String(body.scan_id ?? "");
  const text = String(body.message ?? "").trim().slice(0, 800);
  const emergencyNumber = String(body.emergency_number ?? "112").replace(/[^0-9+]/g, "").slice(0, 6) || "112";
  if (!text) return json({ error: "empty_message" }, 400);

  const { data: scan } = await admin
    .from("scans")
    .select("id, card_id, created_at")
    .eq("id", scanId)
    .maybeSingle();
  if (!scan || scan.card_id !== card.id) return json({ error: "invalid_scan" }, 400);
  if (Date.now() - new Date(scan.created_at).getTime() > CHAT_WINDOW_MS) {
    return json({ error: "scan_expired" }, 400);
  }

  const { count } = await admin
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("scan_id", scanId);
  if ((count ?? 0) >= MAX_MESSAGES_PER_SCAN) return json({ error: "limit_reached" }, 429);

  // 1) el mensaje del testigo llega a la familia al instante
  await admin.from("messages").insert({ scan_id: scanId, card_id: card.id, role: "user", content: text });

  const { data: history } = await admin
    .from("messages")
    .select("role, content")
    .eq("scan_id", scanId)
    .order("id", { ascending: true });

  // 2) Gemini responde usando la ficha médica
  let reply: string;
  try {
    reply = await gemini((history ?? []) as Turn[], { system: systemPrompt(card, emergencyNumber) });
  } catch (err) {
    console.error(err);
    reply = `Llama al ${emergencyNumber} ahora y sigue las instrucciones del operador. ` +
      `Datos clave para los sanitarios: alergias: ${card.allergies || "no indicadas"}; ` +
      `condiciones: ${card.conditions || "no indicadas"}; medicación: ${card.medications || "no indicada"}.`;
  }

  await admin.from("messages").insert({ scan_id: scanId, card_id: card.id, role: "assistant", content: reply });
  return json({ reply });
}

async function handleTranslate(body: Record<string, unknown>, card: Card) {
  const target = String(body.lang ?? "en").slice(0, 20);
  const labels = (body.labels ?? {}) as Record<string, string>;
  if (JSON.stringify(labels).length > 6000) return json({ error: "too_large" }, 413);

  const payload = {
    labels,
    card: {
      allergies: card.allergies ?? "",
      medications: card.medications ?? "",
      conditions: card.conditions ?? "",
      notes: card.notes ?? "",
    },
  };
  const out = await gemini(
    [{
      role: "user",
      content: `Translate every string value of this JSON into the language with BCP-47 code "${target}". ` +
        `Keep all keys, the "|" separators, people's names, phone numbers and medication names unchanged. ` +
        `Empty strings stay empty. Return ONLY the JSON with the same structure.\n\n${JSON.stringify(payload)}`,
    }],
    { system: "You are a professional medical translator for emergency information.", json: true },
  );
  return json(JSON.parse(out));
}

const BLOOD_TYPES = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
const EXTRACT_PROMPT = `Lee este documento (informe médico, receta, caja de medicamento o tarjeta sanitaria) y extrae SOLO la información útil para una ficha de emergencia.
Devuelve JSON con exactamente estas claves:
{"full_name": "", "birth_year": null, "blood_type": "", "allergies": "", "conditions": "", "medications": "", "notes": ""}
- full_name: nombre del paciente si aparece.
- birth_year: año de nacimiento (número) si aparece o se deduce de la fecha de nacimiento; si no, null.
- blood_type: uno de ${BLOOD_TYPES.join(", ")} o "".
- allergies: alergias (medicamentos, alimentos, otras), separadas por comas.
- conditions: enfermedades o diagnósticos relevantes, en lenguaje sencillo, separados por comas.
- medications: medicación habitual con dosis si aparece, separada por comas.
- notes: otra información vital para sanitarios (marcapasos, prótesis, embarazo, dispositivos…), breve.
Escribe en español y con frases cortas. NO inventes nada: si un dato no aparece, deja "" o null.`;

// Lee un informe médico (foto o PDF) con Gemini Vision y devuelve los campos de la ficha.
// No se guarda el documento: solo se procesa y se devuelve el texto extraído.
async function handleExtract(req: Request, body: Record<string, unknown>) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData } = await admin.auth.getUser(jwt);
  if (!userData?.user) return json({ error: "not_authenticated" }, 401);

  const data = typeof body.data === "string" ? body.data : "";
  const mime = typeof body.mime === "string" ? body.mime : "";
  if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(mime)) return json({ error: "unsupported_type" }, 400);
  if (!data || data.length > 6_000_000) return json({ error: "too_large" }, 413);

  const out = await gemini([], {
    json: true,
    timeoutMs: 30000,
    system: "Eres un asistente que extrae datos médicos de documentos para una ficha de emergencia. Eres preciso y nunca inventas.",
    contents: [{ role: "user", parts: [{ inlineData: { mimeType: mime, data } }, { text: EXTRACT_PROMPT }] }],
  });
  const raw = JSON.parse(out) as Record<string, unknown>;
  const text = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string).trim().slice(0, 500) : "");
  const year = Number(raw.birth_year);
  const blood = text("blood_type").toUpperCase().replace(/\s/g, "");
  return json({
    full_name: text("full_name"),
    birth_year: Number.isInteger(year) && year > 1900 && year <= new Date().getFullYear() ? year : null,
    blood_type: BLOOD_TYPES.includes(blood) ? blood : "",
    allergies: text("allergies"),
    conditions: text("conditions"),
    medications: text("medications"),
    notes: text("notes"),
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const body = (await req.json()) as Record<string, unknown>;
    if (body.action === "extract") return await handleExtract(req, body);

    const card = await loadCard(String(body.slug ?? ""));
    if (!card) return json({ error: "card_not_found" }, 404);

    if (body.action === "translate") return await handleTranslate(body, card);
    return await handleChat(body, card);
  } catch (err) {
    console.error(err);
    return json({ error: String(err) }, 500);
  }
});
