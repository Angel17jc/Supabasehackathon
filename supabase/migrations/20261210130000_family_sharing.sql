-- =========================================================
-- QR Vital: compartir el panel familiar
-- Otros familiares se unen con un link secreto y reciben las
-- mismas alertas en vivo (escaneo, ubicación y chat).
-- =========================================================

-- Token secreto para invitar familiares (distinto del slug público del QR)
alter table public.cards
  add column if not exists family_token text unique
  default substr(md5(random()::text || clock_timestamp()::text), 1, 16);
update public.cards
   set family_token = substr(md5(random()::text || clock_timestamp()::text || id::text), 1, 16)
 where family_token is null;
alter table public.cards alter column family_token set not null;

-- Familiares que siguen una ficha
create table if not exists public.card_members (
  card_id    uuid not null references public.cards(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (card_id, user_id)
);
alter table public.card_members enable row level security;

create policy "members_select_self" on public.card_members for select to authenticated
  using (user_id = (select auth.uid()));
create policy "members_delete_self" on public.card_members for delete to authenticated
  using (user_id = (select auth.uid()));

-- ¿Puede este usuario ver la ficha? (dueño o familiar)
create or replace function public.can_view_card(p_card_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.cards c
                 where c.id = p_card_id and c.owner_id = auth.uid())
      or exists (select 1 from public.card_members m
                 where m.card_id = p_card_id and m.user_id = auth.uid());
$$;
revoke all on function public.can_view_card(uuid) from public;
grant execute on function public.can_view_card(uuid) to authenticated;

-- Lectura: dueño o familiar. Editar y borrar sigue siendo solo del dueño.
drop policy if exists "cards_select_own" on public.cards;
create policy "cards_select_owner_or_member" on public.cards for select to authenticated
  using (
    owner_id = (select auth.uid())
    or exists (select 1 from public.card_members m
               where m.card_id = cards.id and m.user_id = (select auth.uid()))
  );

drop policy if exists "scans_select_owner" on public.scans;
create policy "scans_select_family" on public.scans for select to authenticated
  using (public.can_view_card(card_id));

drop policy if exists "messages_select_owner" on public.messages;
create policy "messages_select_family" on public.messages for select to authenticated
  using (public.can_view_card(card_id));

-- Unirse a una ficha con el link de invitación
create or replace function public.join_card(p_token text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_card uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select id into v_card from public.cards where family_token = p_token;
  if v_card is null then
    raise exception 'invalid_token';
  end if;
  insert into public.card_members (card_id, user_id)
  values (v_card, auth.uid())
  on conflict do nothing;
  return v_card;
end;
$$;
revoke all on function public.join_card(text) from public;
grant execute on function public.join_card(text) to authenticated;
