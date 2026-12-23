-- Cupons sazonais, primeiro agendamento e vale-presente. Roda numa transação e desfaz tudo.
\set ON_ERROR_STOP on
begin;
\set b '00000000-0000-0000-0000-0000000000e0'
insert into public.businesses (id, slug, name) values (:'b', 'empresa-teste-cupons', 'Empresa Cupons');
insert into public.professionals (id, business_id, display_name) values ('00000000-0000-0000-0000-0000000000e9', :'b', 'Prof');
update public.working_hours set is_open = true, open_time = '08:00', close_time = '20:00', break_start = null, break_end = null where business_id = :'b';
update public.booking_settings set min_advance_minutes = 0, slot_interval_minutes = 30, max_advance_days = 120, online_enabled = true,
  deposit_enabled = true, deposit_percent = 50 where business_id = :'b';
update public.referral_programs set enabled = true, friend_type = 'percent', friend_value = 10, reward_value = 15 where business_id = :'b';
insert into public.services (id, business_id, name, price_cents, duration_minutes, is_combo) values
  ('00000000-0000-0000-0000-0000000000e1', :'b', 'Procedimento', 10000, 30, false),
  ('00000000-0000-0000-0000-0000000000e2', :'b', 'Combo', 20000, 30, true),
  ('00000000-0000-0000-0000-0000000000e3', :'b', 'Limpeza de Pele', 12000, 30, false);
insert into public.coupons (business_id, code, discount_type, discount_value, combo_discount_value, bonus_condition, bonus_discount_value, first_booking_only, service_ids, once_per_client) values
  (:'b', 'CARNAVAL', 'percent', 10, null, 'combo_mais_avulso', 15, false, null, true),
  (:'b', 'MAE', 'percent', 10, 15, null, null, false, null, false),
  (:'b', 'BLACK', 'percent', 15, 20, null, null, false, null, false),
  (:'b', 'PELE', 'percent', 10, null, null, null, false, array['00000000-0000-0000-0000-0000000000e3']::uuid[], false),
  (:'b', 'BEMVINDA10', 'percent', 10, 15, null, null, true, null, true);

create temp table seq (n int);
insert into seq values (0);
create function pg_temp.book(p_services text, p_coupon text, p_phone text, p_email text default '', p_ref text default null)
returns text language plpgsql as $$
declare v_n int; v_at timestamptz; v_id uuid; a public.appointments%rowtype; ids uuid[];
begin
  update seq set n = n + 1 returning n into v_n;
  v_at := ((current_date + 3 + v_n / 10) + time '09:00' + (v_n % 10) * interval '1 hour') at time zone 'America/Sao_Paulo';
  select array_agg(('00000000-0000-0000-0000-0000000000e' || x)::uuid) into ids from unnest(string_to_array(p_services, '+')) x;
  select appointment_id into v_id from public.create_online_booking_v6('00000000-0000-0000-0000-0000000000e0', ids, v_at,
    'Cliente Teste', p_phone, p_email, false, '', md5(random()::text) || md5(random()::text), p_coupon, null, p_ref);
  select * into a from public.appointments where id = v_id;
  return a.price_cents || '/' || a.deposit_cents;
exception when others then return sqlerrm;
end $$;

create function pg_temp.expect(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want and position(p_want in p_got) = 0 then raise exception 'FALHOU %: veio %, esperado %', p_label, p_got, p_want; end if;
  raise notice 'ok % = %', p_label, p_got;
end $$;

-- 1. Cada cupom em procedimento e em combo (valor final / sinal em centavos)
select pg_temp.expect('CARNAVAL procedimento', pg_temp.book('1', 'CARNAVAL', '5531900000001'), '9000/4500');
select pg_temp.expect('CARNAVAL combo sozinho', pg_temp.book('2', 'CARNAVAL', '5531900000002'), '18000/9000');
select pg_temp.expect('CARNAVAL procedimento+combo', pg_temp.book('1+2', 'CARNAVAL', '5531900000003'), '25500/12750');
select pg_temp.expect('MAE procedimento', pg_temp.book('1', 'mãe', '5531900000004'), '9000/4500');
select pg_temp.expect('MAE igual a mãe', pg_temp.book('1', 'MAE', '5531900000005'), '9000/4500');
select pg_temp.expect('MAE combo', pg_temp.book('2', ' Mãe ', '5531900000006'), '17000/8500');
select pg_temp.expect('MAE procedimento+combo', pg_temp.book('1+2', 'MAE', '5531900000007'), '26000/13000');
select pg_temp.expect('BLACK procedimento', pg_temp.book('1', 'black', '5531900000008'), '8500/4250');
select pg_temp.expect('BLACK combo', pg_temp.book('2', 'BLACK', '5531900000009'), '16000/8000');
select pg_temp.expect('PELE na limpeza', pg_temp.book('3', 'PELE', '5531900000010'), '10800/5400');
-- 5. PELE não funciona em epilação
select pg_temp.expect('PELE em epilação', pg_temp.book('1', 'PELE', '5531900000011'), 'CUPOM_NAO_APLICAVEL');

-- 6. BEMVINDA: nova passa; já agendada bloqueia por WhatsApp e por e-mail; cancelado não conta
select pg_temp.expect('BEMVINDA nova', pg_temp.book('1', 'bemvinda10', '5531900000020', 'nova@exemplo.com'), '9000/4500');
select pg_temp.expect('BEMVINDA mesmo WhatsApp', pg_temp.book('1', 'BEMVINDA10', '5531900000020', 'outra@exemplo.com'), 'CUPOM_SO_PRIMEIRO');
select pg_temp.expect('BEMVINDA mesmo e-mail', pg_temp.book('1', 'BEMVINDA10', '5531900000021', 'NOVA@exemplo.com'), 'CUPOM_SO_PRIMEIRO');
update public.appointments set status = 'cancelled' where business_id = :'b' and client_id in (select id from public.clients where phone = '5531900000020');
select pg_temp.expect('BEMVINDA depois de cancelado', pg_temp.book('2', 'BEMVINDA10', '5531900000020', 'nova@exemplo.com'), '17000/8500');

-- 4. Cupom não soma com indicação nem com presente da fidelidade
update public.clients set referral_code = 'AMIGA2345' where business_id = :'b' and phone = '5531900000001';
select pg_temp.expect('amiga indicada sem cupom', pg_temp.book('1', null, '5531900000030', 'a30@exemplo.com', 'AMIGA2345'), '9000/4500');
select pg_temp.expect('amiga com BEMVINDA fica só com o cupom', pg_temp.book('2', 'BEMVINDA10', '5531900000031', 'a31@exemplo.com', 'AMIGA2345'), '17000/8500');
do $$ begin
  perform public.loyalty_apply((select id from public.appointments where business_id = '00000000-0000-0000-0000-0000000000e0' and coupon_id is not null and status <> 'cancelled' limit 1));
  raise exception 'FALHOU: fidelidade somou com cupom';
exception when others then
  if sqlerrm <> 'FIDELIDADE_COM_CUPOM' then raise; end if;
  raise notice 'ok cupom + fidelidade bloqueado';
end $$;

-- 2. Um minuto antes, primeiro e último minuto, um minuto depois
do $$
declare t text := 'America/Sao_Paulo'; f date := '2027-05-01'; u date := '2027-05-31';
begin
  assert public.coupon_period(f, u, '2027-04-30 23:59-03', t) = 'CUPOM_NAO_COMECOU';
  assert public.coupon_period(f, u, '2027-05-01 00:00-03', t) is null;
  assert public.coupon_period(f, u, '2027-05-31 23:59-03', t) is null;
  assert public.coupon_period(f, u, '2027-06-01 00:00-03', t) = 'CUPOM_ENCERRADO';
  raise notice 'ok bordas do prazo';
end $$;

-- 7. Vale-presente
create function pg_temp.vale(p_code text, p_days int default 30) returns void language sql as $$
  insert into public.gift_cards (business_id, code, kind, service_name, service_ids, amount_cents, balance_cents, buyer_name, buyer_email, buyer_phone, recipient_name, status, paid_at, expires_at)
  values ('00000000-0000-0000-0000-0000000000e0', p_code, 'procedimento', 'Procedimento', array['00000000-0000-0000-0000-0000000000e1']::uuid[], 10000, 10000,
    'Comprador', 'comprador@exemplo.com', '5531900000099', 'Presenteada', 'ativo', now(), now() + p_days * interval '1 day');
$$;
create function pg_temp.apply(p_code text) returns text language plpgsql as $$
declare v_id uuid; a public.appointments%rowtype;
begin
  select id into v_id from public.appointments where business_id = '00000000-0000-0000-0000-0000000000e0' order by created_at desc, ctid desc limit 1;
  perform public.gift_card_apply(v_id, p_code);
  select * into a from public.appointments where id = v_id;
  return a.price_cents || '/' || a.deposit_cents;
exception when others then return sqlerrm;
end $$;
create function pg_temp.last(p_phone text) returns uuid language sql as $$
  select a.id from public.appointments a join public.clients c on c.id = a.client_id
   where c.phone = p_phone and a.business_id = '00000000-0000-0000-0000-0000000000e0' and a.status <> 'cancelled' order by a.starts_at desc limit 1;
$$;
create function pg_temp.use(p_phone text, p_services text, p_code text) returns text language plpgsql as $$
declare r text; v_id uuid; a public.appointments%rowtype;
begin
  r := pg_temp.book(p_services, null, p_phone, p_phone || '@exemplo.com');
  if r not like '%/%' then return r; end if;
  v_id := pg_temp.last(p_phone);
  perform public.gift_card_apply(v_id, p_code);
  select * into a from public.appointments where id = v_id;
  return a.price_cents || '/' || a.deposit_cents;
exception when others then return sqlerrm;
end $$;

select pg_temp.vale('VP-AAAA-0001');
select pg_temp.expect('vale zera procedimento e sinal', pg_temp.use('5531900000040', '1', 'VP-AAAA-0001'), '0/0');
select pg_temp.expect('vale usado não repete', pg_temp.use('5531900000041', '1', 'VP-AAAA-0001'), 'VALE_USADO');
update public.appointments set status = 'cancelled' where id = pg_temp.last('5531900000040');
update public.services set price_cents = 12000 where id = '00000000-0000-0000-0000-0000000000e1';
select pg_temp.expect('depois de cancelar volta, e cobre o preço novo; extra paga só o que somou', pg_temp.use('5531900000040', '1+3', 'VP-AAAA-0001'), '12000/6000');
select pg_temp.vale('VP-AAAA-0002', -1);
select pg_temp.expect('vale vencido', pg_temp.use('5531900000042', '1', 'VP-AAAA-0002'), 'VALE_VENCIDO');
select pg_temp.vale('VP-AAAA-0003', 1);
select pg_temp.expect('atendimento depois da validade', pg_temp.use('5531900000043', '1', 'VP-AAAA-0003'), 'VALE_FORA_VALIDADE');
select pg_temp.vale('VP-AAAA-0004');
select pg_temp.expect('agendamento com cupom', pg_temp.book('1', 'MAE', '5531900000044'), '10800/5400');
do $$ begin
  perform public.gift_card_apply(pg_temp.last('5531900000044'), 'VP-AAAA-0004');
  raise exception 'FALHOU: vale somou com cupom';
exception when others then
  if sqlerrm <> 'VALE_COM_CUPOM' then raise; end if;
  raise notice 'ok vale + cupom bloqueado';
end $$;

-- carimbo vai para quem foi atendida, não para quem comprou
update public.loyalty_programs set enabled = true, start_date = current_date where business_id = :'b';
update public.appointments set status = 'completed' where id = pg_temp.last('5531900000040');
select pg_temp.expect('carimbo da presenteada', public.loyalty_stamps((select id from public.clients where business_id = :'b' and phone = '5531900000040'))::text, '1');
select pg_temp.expect('comprador sem cadastro/carimbo', (select count(*) from public.clients where business_id = :'b' and phone = '5531900000099')::text, '0');
rollback;
