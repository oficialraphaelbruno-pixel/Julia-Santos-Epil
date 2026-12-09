-- =====================================================================
-- Insights do site: contagem anônima de visitas e cliques (sem cookies).
-- visitor_hash = hash(segredo + dia + IP + navegador), troca todo dia; o IP
-- não é guardado. Gravação só pelo servidor (chave secreta); a equipe lê.
-- =====================================================================
create table public.site_events (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind text not null check (kind in ('pageview', 'booking_click', 'whatsapp_click', 'instagram_click')),
  path text not null check (length(path) <= 200),
  source text not null default 'direto' check (source in ('direto', 'instagram', 'google', 'whatsapp', 'facebook', 'tiktok', 'outro')),
  device text not null default 'celular' check (device in ('celular', 'computador')),
  visitor_hash text not null check (length(visitor_hash) <= 64),
  created_at timestamptz not null default now()
);
create index site_events_business_time_idx on public.site_events (business_id, created_at desc);

alter table public.site_events enable row level security;
revoke all on public.site_events from anon, authenticated;
grant select on public.site_events to authenticated;
create policy "membros leem insights" on public.site_events
  for select to authenticated using (public.is_member(business_id));

-- Resumo para o painel (respeita o RLS de quem chama).
create or replace function public.site_insights(p_business_id uuid, p_from timestamptz, p_to timestamptz, p_tz text default 'America/Sao_Paulo')
returns jsonb language sql stable security invoker set search_path = '' as $$
  with ev as (
    select * from public.site_events e
     where e.business_id = p_business_id and e.created_at >= p_from and e.created_at < p_to
  ), pv as (select * from ev where kind = 'pageview')
  select jsonb_build_object(
    'views', (select count(*) from pv),
    'visits', (select count(distinct visitor_hash) from pv),
    'booking_clicks', (select count(*) from ev where kind = 'booking_click'),
    'booking_clickers', (select count(distinct visitor_hash) from ev where kind = 'booking_click'),
    'whatsapp_clicks', (select count(*) from ev where kind = 'whatsapp_click'),
    'instagram_clicks', (select count(*) from ev where kind = 'instagram_click'),
    'bookings', (select count(*) from public.appointments a
                  where a.business_id = p_business_id and a.source = 'online'
                    and a.created_at >= p_from and a.created_at < p_to),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'views', v, 'visits', u) order by d)
                from (select (created_at at time zone p_tz)::date as d, count(*) as v, count(distinct visitor_hash) as u
                        from pv group by 1) s), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'views', v) order by v desc)
                from (select path, count(*) as v from pv group by path order by v desc limit 8) s), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source', source, 'visits', u) order by u desc)
                from (select source, count(distinct visitor_hash) as u from pv group by source) s), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('device', device, 'visits', u) order by u desc)
                from (select device, count(distinct visitor_hash) as u from pv group by device) s), '[]'::jsonb)
  );
$$;
grant execute on function public.site_insights(uuid, timestamptz, timestamptz, text) to authenticated;
