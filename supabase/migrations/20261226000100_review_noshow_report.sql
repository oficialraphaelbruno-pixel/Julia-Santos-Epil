-- =====================================================================
-- 1) Link de avaliação no Google (mostrado às clientes depois do atendimento).
-- 2) Controle de faltas: depois de N faltas, o agendamento online exige o
--    pagamento completo antecipado. A equipe pode "perdoar" as faltas.
-- 3) Resumo do mês por e-mail: lista de destinatários (configurada no painel).
-- =====================================================================
alter table public.businesses
  add column if not exists google_review_url text
    check (google_review_url is null or (google_review_url ~ '^https://' and length(google_review_url) <= 300)),
  add column if not exists monthly_report_emails text[] not null default '{}'
    check (cardinality(monthly_report_emails) <= 5);

alter table public.booking_settings
  add column if not exists no_show_limit integer not null default 2 check (no_show_limit between 0 and 10);

alter table public.clients
  add column if not exists no_show_forgiven_at timestamptz;

-- Faltas que contam (depois do último "perdoar faltas").
create or replace function public.client_no_show_count(p_client_id uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.appointments a
    join public.clients c on c.id = a.client_id
   where a.client_id = p_client_id and a.status = 'no_show'
     and a.starts_at > coalesce(c.no_show_forgiven_at, '-infinity'::timestamptz);
$$;
revoke execute on function public.client_no_show_count(uuid) from public, anon;
grant execute on function public.client_no_show_count(uuid) to authenticated, service_role;
