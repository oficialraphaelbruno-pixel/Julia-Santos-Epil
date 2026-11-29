-- =====================================================================
-- Quiz "Sua pele está pronta para a epilação?" (para leads) e página de
-- pós-atendimento (para clientes).
-- * Inscrições para novidades ganham as origens "quiz" e "pos".
-- * quiz_responses: resultado do quiz, sem dados pessoais (só a faixa do
--   resultado, a pontuação e a origem do link), para a dona ver quantas
--   pessoas fizeram e qual resultado tiveram.
-- =====================================================================

alter table public.newsletter_subscribers drop constraint newsletter_subscribers_source_check;
alter table public.newsletter_subscribers
  add constraint newsletter_subscribers_source_check check (source in ('site', 'faq', 'assistente', 'quiz', 'pos'));

create or replace function public.subscribe_newsletter(p_business_id uuid, p_email text, p_source text default 'site')
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare v_email text := lower(trim(coalesce(p_email, '')));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'EMAIL_INVALIDO' using errcode = 'P0001';
  end if;
  if p_source not in ('site', 'faq', 'assistente', 'quiz', 'pos') then p_source := 'site'; end if;
  insert into public.newsletter_subscribers (business_id, email, source)
  values (p_business_id, v_email, p_source)
  on conflict (business_id, lower(email)) do update
     set unsubscribed_at = null,
         consent_at = case when public.newsletter_subscribers.unsubscribed_at is not null then now()
                           else public.newsletter_subscribers.consent_at end;
  return true;
end;
$$;
revoke execute on function public.subscribe_newsletter(uuid, text, text) from public, anon, authenticated;
grant execute on function public.subscribe_newsletter(uuid, text, text) to service_role;

create table public.quiz_responses (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  result text not null check (result in ('ready', 'evolving', 'needs_care')),
  score_percent integer not null check (score_percent between 0 and 100),
  source text check (source is null or length(source) <= 40),
  created_at timestamptz not null default now()
);
create index quiz_responses_business_idx on public.quiz_responses (business_id, created_at desc);
alter table public.quiz_responses enable row level security;
revoke all on public.quiz_responses from anon;
create policy "membros leem resultados do quiz" on public.quiz_responses
  for select to authenticated using (public.is_member(business_id));
