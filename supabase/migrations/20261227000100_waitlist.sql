-- =====================================================================
-- Lista de espera: a cliente pede para ser avisada se abrir horário num dia.
-- Quando um agendamento daquele dia é cancelado (ou o sinal vence), o servidor
-- confere se há horário livre para os procedimentos dela e avisa por e-mail.
-- Gravação só pelo servidor (site público); a equipe lê e gerencia no painel.
-- =====================================================================
create table public.waitlist_entries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  phone text not null check (phone ~ '^[0-9]{10,15}$'),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  service_ids uuid[] not null check (cardinality(service_ids) between 1 and 5),
  service_names text not null default '' check (length(service_names) <= 300),
  day date not null,
  status text not null default 'active' check (status in ('active', 'notified', 'booked', 'cancelled', 'expired')),
  notified_count integer not null default 0,
  last_notified_at timestamptz,
  created_at timestamptz not null default now()
);
create index waitlist_business_day_idx on public.waitlist_entries (business_id, day, status);
create unique index waitlist_unique_active on public.waitlist_entries (business_id, phone, day) where status in ('active', 'notified');

alter table public.waitlist_entries enable row level security;
revoke all on public.waitlist_entries from anon, authenticated;
grant select, update, delete on public.waitlist_entries to authenticated;
create policy "membros veem lista de espera" on public.waitlist_entries
  for select to authenticated using (public.is_member(business_id));
create policy "membros alteram lista de espera" on public.waitlist_entries
  for update to authenticated using (public.is_member(business_id)) with check (public.is_member(business_id));
create policy "membros removem da lista de espera" on public.waitlist_entries
  for delete to authenticated using (public.is_member(business_id));
