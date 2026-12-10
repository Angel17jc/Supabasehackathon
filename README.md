# 🚑 QR Vital

**Un QR de emergencia que avisa a tu familia en cuanto alguien lo escanea.**
*An emergency QR code that alerts your family the moment someone scans it.*

Creas la ficha médica de alguien que quieres (alergias, medicación, enfermedades, contactos). Si tiene una emergencia y alguien escanea su QR:

1. **Quien ayuda** ve la información clave al instante, puede llamar a emergencias o a los contactos con un toque, y recibe **guía de primeros auxilios con IA (Gemini)** que conoce la ficha médica.
2. **La familia** recibe una **alerta en vivo** con la hora, la **ubicación** en un mapa y la **conversación en tiempo real** entre el testigo y la IA.
3. Si quien escanea habla otro idioma, la ficha se **traduce automáticamente**.
4. **Rellenar la ficha con una foto o PDF del informe médico**: Gemini Vision extrae alergias, medicación, enfermedades y grupo sanguíneo (el documento no se guarda).
5. **Compartir el panel con familiares**: con un link o un QR de invitación, otros familiares reciben las mismas alertas en vivo en su móvil.

Sin registro: se usa inicio de sesión anónimo.

## Cómo usa Supabase

| Función | Para qué |
|---|---|
| **Auth** (anónimo) | Crear fichas sin registro. Cada usuario solo ve sus fichas. |
| **Database** + RLS | `cards`, `scans`, `messages` y `card_members` con políticas por dueño o familiar invitado (`join_card`, `can_view_card`). Quien escanea solo accede a una ficha por su slug mediante RPCs `security definer` (`get_public_card`, `register_scan`, `set_scan_location`). |
| **Realtime** | El panel familiar escucha `INSERT`/`UPDATE` en `scans` y `messages` (respetando RLS): la alerta, la ubicación y el chat aparecen al instante. |
| **Storage** | Bucket `photos` para la foto de la persona (para que la reconozcan). |
| **Edge Functions** | `emergency-assist`: llama a Gemini con la ficha médica como contexto (chat de primeros auxilios, traducción y lectura de informes con Gemini Vision). Si un modelo está saturado, prueba el siguiente. La API key de Gemini vive solo como secret del servidor. |

## Stack
Vite + React + TypeScript · supabase-js · qrcode · Gemini API · Vercel

## Puesta en marcha
1. Crea un proyecto en Supabase y aplica las migraciones de [`supabase/migrations/`](supabase/migrations/) con `npx supabase db push`.
2. Ve a Authentication → Sign In / Providers y activa **Anonymous sign-ins**.
3. Ve a Edge Functions → Secrets y añade `GEMINI_API_KEY`.
4. Despliega la función:
   ```bash
   npx supabase functions deploy emergency-assist --no-verify-jwt --project-ref <ref>
   ```
5. Copia `.env.example` a `.env` y rellena `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
6. Ejecuta `npm install` y después `npm run dev`.

> ⚕️ La IA no sustituye a los servicios de emergencia. Siempre indica primero llamar al número local de emergencias.

Hecho en el Supabase Builder Day.
