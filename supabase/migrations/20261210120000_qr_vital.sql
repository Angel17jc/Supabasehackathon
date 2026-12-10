-- =========================================================
-- QR Vital: QR de emergencia que avisa a tu familia
-- Pega este archivo entero en Supabase > SQL Editor > Run
-- =========================================================

-- 1) Fichas médicas (cada usuario, aunque sea anónimo, ve y edita solo las suyas)
create table if not exists public.cards (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slug        text not null unique default substr(md5(random()::text || clock_timestamp()::text), 1, 10),
  full_name   text not null check (char_length(full_name) between 1 and 120),
  birth_year  int check (birth_year between 1900 and 2100),
  blood_type  text,
  allergies   text,
  medications text,
  conditions  text,
  notes       text,
  contacts    jsonb not null default '[]'::jsonb,   -- [{name, relation, phone}]
  photo_path  text,
  created_at  timestamptz not null default now()
);

alter table public.cards enable row level security;

create policy "cards_select_own" on public.cards for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "cards_insert_own" on public.cards for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "cards_update_own" on public.cards for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "cards_delete_own" on public.cards for delete to authenticated
  using (owner_id = (select auth.uid()));

-- 2) Escaneos: cada vez que alguien abre el QR
create table if not exists public.scans (
  id          uuid primary key default gen_random_uuid(),
  card_id     uuid not null references public.cards(id) on delete cascade,
  lat         double precision,
  lng         double precision,
  accuracy    double precision,
  user_agent  text,
  created_at  timestamptz not null default now()
);
create index if not exists scans_card_created_idx on public.scans (card_id, created_at desc);

alter table public.scans enable row level security;

create policy "scans_select_owner" on public.scans for select to authenticated
  using (exists (select 1 from public.cards c
                 where c.id = scans.card_id and c.owner_id = (select auth.uid())));

-- 3) Conversación entre quien escanea y el asistente IA (la familia la ve en vivo)
create table if not exists public.messages (
  id          bigint generated always as identity primary key,
  scan_id     uuid not null references public.scans(id) on delete cascade,
  card_id     uuid not null references public.cards(id) on delete cascade,
  role        text not null check (role in ('user', 'assistant')),
  content     text not null,
  created_at  timestamptz not null default now()
);
create index if not exists messages_scan_idx on public.messages (scan_id, id);

alter table public.messages enable row level security;

create policy "messages_select_owner" on public.messages for select to authenticated
  using (exists (select 1 from public.cards c
                 where c.id = messages.card_id and c.owner_id = (select auth.uid())));

-- 4) Acceso público controlado: quien escanea solo puede leer UNA ficha por su slug
create or replace function public.get_public_card(p_slug text)
returns table (
  full_name text, birth_year int, blood_type text, allergies text,
  medications text, conditions text, notes text, contacts jsonb, photo_path text
)
language sql stable security definer set search_path = public
as $$
  select c.full_name, c.birth_year, c.blood_type, c.allergies,
         c.medications, c.conditions, c.notes, c.contacts, c.photo_path
  from public.cards c
  where c.slug = p_slug;
$$;

-- Registra el escaneo -> dispara la alerta en vivo (Realtime) a la familia
create or replace function public.register_scan(p_slug text, p_user_agent text default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_card uuid;
  v_scan uuid;
begin
  select id into v_card from public.cards where slug = p_slug;
  if v_card is null then
    raise exception 'card_not_found';
  end if;

  -- anti-spam: máximo 20 escaneos por minuto por ficha
  if (select count(*) from public.scans
      where card_id = v_card and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'too_many_scans';
  end if;

  insert into public.scans (card_id, user_agent)
  values (v_card, left(p_user_agent, 300))
  returning id into v_scan;

  return v_scan;
end;
$$;

-- Añade la ubicación cuando el navegador de quien escanea la entrega
create or replace function public.set_scan_location(
  p_scan_id uuid, p_lat double precision, p_lng double precision, p_accuracy double precision
)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  update public.scans
     set lat = p_lat, lng = p_lng, accuracy = p_accuracy
   where id = p_scan_id
     and lat is null
     and created_at > now() - interval '30 minutes';
end;
$$;

revoke all on function public.get_public_card(text) from public;
revoke all on function public.register_scan(text, text) from public;
revoke all on function public.set_scan_location(uuid, double precision, double precision, double precision) from public;
grant execute on function public.get_public_card(text) to anon, authenticated;
grant execute on function public.register_scan(text, text) to anon, authenticated;
grant execute on function public.set_scan_location(uuid, double precision, double precision, double precision) to anon, authenticated;

-- 5) Realtime: la familia recibe escaneos, ubicación y chat al instante
alter publication supabase_realtime add table public.scans, public.messages;

-- 6) Storage: foto de la persona (para que la reconozcan)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "photos_insert_own_folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "photos_delete_own_folder" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
