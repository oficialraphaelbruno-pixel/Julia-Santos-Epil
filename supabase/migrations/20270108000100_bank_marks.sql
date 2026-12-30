-- Quadro "Deveria ter no banco": saldos conferidos e movimentos da conta que não são receita nem despesa.
create table public.bank_marks (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('saldo', 'saida', 'entrada')),
  amount_cents bigint not null check (amount_cents >= 0 and amount_cents < 100000000),
  note text check (char_length(note) <= 160),
  at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index bank_marks_business_at on public.bank_marks (business_id, at desc);
alter table public.bank_marks enable row level security;
create policy bank_marks_owner on public.bank_marks for all to authenticated
  using (public.is_owner(business_id)) with check (public.is_owner(business_id));
revoke all on public.bank_marks from anon;
grant select, insert, delete on public.bank_marks to authenticated;
grant all on public.bank_marks to service_role;
