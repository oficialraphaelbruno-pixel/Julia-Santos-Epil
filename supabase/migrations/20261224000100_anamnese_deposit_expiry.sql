-- =====================================================================
-- 1) Ficha de anamnese preenchida no agendamento online.
--    Dados de saúde (sensíveis, LGPD): só a equipe do studio lê (RLS);
--    gravação apenas pelo servidor (chave secreta). Nada é exposto ao navegador.
-- 2) Sinal não pago no prazo: o agendamento é cancelado sozinho e o horário liberado.
-- =====================================================================
alter table public.booking_settings
  add column if not exists require_anamnese boolean not null default false;

create table if not exists public.anamneses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  client_id uuid not null,
  appointment_id uuid references public.appointments (id) on delete set null,
  answers jsonb not null,
  signed_name text not null check (length(signed_name) between 3 and 160),
  signed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key (business_id, client_id) references public.clients (business_id, id) on delete cascade
);
create index if not exists anamneses_client_idx on public.anamneses (client_id, created_at desc);
create unique index if not exists anamneses_appointment_idx on public.anamneses (appointment_id) where appointment_id is not null;

alter table public.anamneses enable row level security;
revoke all on public.anamneses from anon, authenticated;
grant select on public.anamneses to authenticated;
drop policy if exists "membros leem fichas de anamnese" on public.anamneses;
create policy "membros leem fichas de anamnese" on public.anamneses
  for select to authenticated using (public.is_member(business_id));

-- Cancela os agendamentos com sinal vencido (online, pendentes) e devolve quais foram.
create or replace function public.expire_overdue_deposits(p_business_id uuid default null)
returns table (appointment_id uuid)
language sql volatile security definer set search_path = '' as $$
  update public.appointments a
     set status = 'cancelled',
         cancelled_at = now(),
         cancelled_by = 'studio',
         cancel_reason = 'Sinal não pago no prazo: horário liberado automaticamente.'
   where a.deposit_status = 'aguardando'
     and a.status = 'pending'
     and a.deposit_due_at is not null
     and a.deposit_due_at < now()
     -- Só horários que ainda não aconteceram: atendimento antigo não é "liberado" nem gera e-mail.
     and a.starts_at > now()
     and (p_business_id is null or a.business_id = p_business_id)
  returning a.id;
$$;
revoke all on function public.expire_overdue_deposits(uuid) from public, anon, authenticated;
grant execute on function public.expire_overdue_deposits(uuid) to service_role;
