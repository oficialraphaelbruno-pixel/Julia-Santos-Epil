-- Cupom só na semana do aniversário. Roda numa transação e desfaz tudo ao final.
\set ON_ERROR_STOP on
begin;
insert into public.businesses (id, slug, name) values ('00000000-0000-0000-0000-00000000000d', 'empresa-teste-niver', 'Empresa Niver');
insert into public.professionals (id, business_id, display_name) values ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-00000000000d', 'Prof');
update public.working_hours set is_open = true, open_time = '09:00', close_time = '18:00', break_start = null, break_end = null where business_id = '00000000-0000-0000-0000-00000000000d';
update public.booking_settings set min_advance_minutes = 0, slot_interval_minutes = 30, max_advance_days = 60, online_enabled = true where business_id = '00000000-0000-0000-0000-00000000000d';
insert into public.services (id, business_id, name, price_cents, duration_minutes)
  values ('00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-00000000000d', 'Serviço', 8000, 60);
insert into public.coupons (business_id, code, discount_type, discount_value, once_per_client, birthday_week_only)
  values ('00000000-0000-0000-0000-00000000000d', 'NIVER', 'percent', 10, true, true);

create function pg_temp.book(p_at timestamptz, p_phone text, p_birthday date) returns text language plpgsql as $$
begin
  perform * from public.create_online_booking_v6('00000000-0000-0000-0000-00000000000d', array['00000000-0000-0000-0000-0000000000c4']::uuid[], p_at,
    'Cliente Teste', p_phone, '', false, '', md5(random()::text) || md5(random()::text), 'NIVER', null, null, p_birthday);
  return 'ok';
exception when others then return sqlerrm;
end $$;

do $$
declare
  -- Segunda-feira daqui a ~3 semanas; aniversário no sábado dessa semana.
  mon date := date_trunc('week', now() + interval '21 days')::date;
  bday date := (date_trunc('week', now() + interval '21 days')::date + 5) - interval '30 years';
  r text;
begin
  assert public.in_birthday_week('1999-12-19', '2026-12-14') and public.in_birthday_week('1999-12-19', '2026-12-20'), 'semana 14 a 20/12';
  assert not public.in_birthday_week('1999-12-19', '2026-12-13') and not public.in_birthday_week('1999-12-19', '2026-12-21'), 'fora da semana';
  assert public.in_birthday_week('2000-01-01', '2026-12-28'), 'virada do ano';
  assert public.in_birthday_week('2000-02-29', '2027-02-28'), '29/02';

  r := pg_temp.book((mon + 7 + time '10:00') at time zone 'America/Sao_Paulo', '5531911110001', bday);
  assert r like '%CUPOM_FORA_ANIVERSARIO%', 'semana seguinte: ' || r;
  r := pg_temp.book((mon + time '10:00') at time zone 'America/Sao_Paulo', '5531911110001', null);
  assert r like '%CUPOM_SEM_ANIVERSARIO%', 'sem data: ' || r;
  r := pg_temp.book((mon + time '10:00') at time zone 'America/Sao_Paulo', '5531911110001', bday);
  assert r = 'ok', 'na semana, data da ficha: ' || r;

  update public.clients set birthday = bday where phone = '5531911110001';
  begin
    update public.appointments set starts_at = starts_at + interval '7 days', ends_at = ends_at + interval '7 days' where business_id = '00000000-0000-0000-0000-00000000000d';
    assert false, 'reagendou para fora da semana';
  exception when sqlstate 'P0001' then null;
  end;
  update public.appointments set status = 'completed' where business_id = '00000000-0000-0000-0000-00000000000d';

  r := pg_temp.book((mon + 1 + time '10:00') at time zone 'America/Sao_Paulo', '5531911110001', null);
  assert r like '%CUPOM_JA_UTILIZADO%', 'segunda vez no mesmo ano: ' || r;
  -- O uso do ano anterior não bloqueia o deste aniversário.
  alter table public.appointments disable trigger appointments_birthday_coupon;
  update public.appointments set starts_at = starts_at - interval '1 year', ends_at = ends_at - interval '1 year' where business_id = '00000000-0000-0000-0000-00000000000d';
  alter table public.appointments enable trigger appointments_birthday_coupon;
  r := pg_temp.book((mon + 1 + time '10:00') at time zone 'America/Sao_Paulo', '5531911110001', null);
  assert r = 'ok', 'aniversário seguinte: ' || r;
  raise notice 'Cupom de aniversário: todos os testes passaram.';
end $$;
rollback;
