-- =====================================================================
-- Sequência de retorno por e-mail (follow-up), uma por atendimento concluído:
--   e-mail 1: N dias depois do atendimento (followup_return_days)
--   e-mail 2: quiz de retorno, X dias depois do e-mail 1 se não agendou
--   e-mail 3: personalizado pelas respostas, Y horas depois do e-mail 2
-- Só para quem autorizou novidades. Para quando a cliente agenda ou sai da
-- lista. O link do quiz e o de descadastro usam um token (só o hash fica aqui).
-- Gravação só pelo servidor (chave secreta); a equipe lê.
-- =====================================================================
alter table public.assistant_settings
  add column followup_quiz_enabled boolean not null default false,
  add column followup_second_days integer not null default 7 check (followup_second_days between 1 and 60),
  add column followup_third_hours integer not null default 72 check (followup_third_hours between 24 and 720);

create table public.return_followups (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  appointment_id uuid not null unique references public.appointments (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  token_hash text not null unique check (length(token_hash) = 64),
  email1_at timestamptz,
  email2_at timestamptz,
  email3_at timestamptz,
  quiz jsonb,
  quiz_at timestamptz,
  quiz_opened_at timestamptz,
  stopped_reason text check (stopped_reason is null or stopped_reason in ('agendou', 'descadastrou', 'bloqueada', 'sem_autorizacao')),
  created_at timestamptz not null default now()
);
create index return_followups_business_idx on public.return_followups (business_id, created_at desc);
create index return_followups_client_idx on public.return_followups (client_id);

alter table public.return_followups enable row level security;
revoke all on public.return_followups from anon, authenticated;
grant select on public.return_followups to authenticated;
create policy "membros leem follow-up de retorno" on public.return_followups
  for select to authenticated using (public.is_member(business_id));
