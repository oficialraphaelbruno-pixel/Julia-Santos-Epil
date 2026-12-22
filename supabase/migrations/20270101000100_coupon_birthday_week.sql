-- =====================================================================
-- Cupom "só na semana do aniversário": o atendimento precisa cair na semana
-- (segunda a domingo) do aniversário da cliente. A trava fica na tabela de
-- agendamentos, então vale no site, no painel e no reagendamento.
-- =====================================================================
alter table public.coupons add column if not exists birthday_week_only boolean not null default false;

create or replace function public.in_birthday_week(p_birthday date, p_day date)
returns boolean language sql immutable set search_path = '' as $$
  select exists (
    select 1 from generate_series(-1, 1) g
     cross join lateral (select (p_birthday + make_interval(years => (extract(year from p_day)::int + g) - extract(year from p_birthday)::int))::date as bd) b
     where date_trunc('week', b.bd::timestamp) = date_trunc('week', p_day::timestamp)
  );
$$;

create or replace function public.check_birthday_coupon()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_only boolean;
  v_birthday date;
  v_tz text;
begin
  if new.coupon_id is null or new.status = 'cancelled' then return new; end if;
  if tg_op = 'UPDATE' and new.starts_at is not distinct from old.starts_at
     and new.coupon_id is not distinct from old.coupon_id and new.client_id is not distinct from old.client_id then
    return new;
  end if;
  select c.birthday_week_only into v_only from public.coupons c where c.id = new.coupon_id;
  if not coalesce(v_only, false) then return new; end if;
  -- Vale o aniversário do cadastro; cliente nova: a data informada na ficha, no próprio agendamento.
  select cl.birthday into v_birthday from public.clients cl where cl.id = new.client_id;
  v_birthday := coalesce(v_birthday, nullif(current_setting('app.declared_birthday', true), '')::date);
  if v_birthday is null then raise exception 'CUPOM_SEM_ANIVERSARIO' using errcode = 'P0001'; end if;
  select b.timezone into v_tz from public.businesses b where b.id = new.business_id;
  if not public.in_birthday_week(v_birthday, (new.starts_at at time zone v_tz)::date) then
    raise exception 'CUPOM_FORA_ANIVERSARIO' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists appointments_birthday_coupon on public.appointments;
create trigger appointments_birthday_coupon before insert or update of starts_at, coupon_id, client_id on public.appointments
  for each row execute function public.check_birthday_coupon();

-- Aviso já na hora de aplicar o cupom no site (a trava definitiva é a de cima).
create or replace function public.coupon_birthday_error(p_business_id uuid, p_code text, p_phone text, p_starts_at timestamptz)
returns text language sql stable security definer set search_path = '' as $$
  select 'CUPOM_FORA_ANIVERSARIO'
    from public.coupons c
    join public.businesses b on b.id = c.business_id
    join public.clients cl on cl.business_id = c.business_id and cl.phone = p_phone
   where c.business_id = p_business_id and c.code = upper(trim(p_code)) and c.birthday_week_only
     and cl.birthday is not null and not public.in_birthday_week(cl.birthday, (p_starts_at at time zone b.timezone)::date);
$$;
revoke all on function public.coupon_birthday_error(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.coupon_birthday_error(uuid, text, text, timestamptz) to service_role;

create or replace function public.coupon_check_multi(
  p_business_id uuid,
  p_code text,
  p_service_ids uuid[],
  p_phone text,
  p_lock boolean default false
) returns table (coupon_id uuid, code text, discount_cents integer, original_cents integer, final_cents integer, error text)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_c public.coupons%rowtype;
  v_total integer;
  v_eligible integer;
  v_tz text;
  v_today date;
  v_used integer;
  v_discount integer;
begin
  select coalesce(sum(s.price_cents), 0)::int, count(*) into v_total, v_used
    from public.services s where s.id = any (coalesce(p_service_ids, '{}')) and s.business_id = p_business_id;
  if v_used = 0 or v_used <> cardinality(p_service_ids) then
    return query select null::uuid, null::text, 0, 0, 0, 'CUPOM_NAO_APLICAVEL'; return;
  end if;

  if p_lock then
    select * into v_c from public.coupons c where c.business_id = p_business_id and c.code = upper(trim(p_code)) for update;
  else
    select * into v_c from public.coupons c where c.business_id = p_business_id and c.code = upper(trim(p_code));
  end if;
  if not found or not v_c.active then
    return query select null::uuid, null::text, 0, v_total, v_total, 'CUPOM_INVALIDO'; return;
  end if;

  select b.timezone into v_tz from public.businesses b where b.id = p_business_id;
  v_today := (now() at time zone v_tz)::date;
  if (v_c.valid_from is not null and v_today < v_c.valid_from) or (v_c.valid_until is not null and v_today > v_c.valid_until) then
    return query select v_c.id, v_c.code, 0, v_total, v_total, 'CUPOM_EXPIRADO'; return;
  end if;

  select coalesce(sum(s.price_cents), 0)::int into v_eligible
    from public.services s
   where s.id = any (p_service_ids) and s.business_id = p_business_id
     and (v_c.service_ids is null or cardinality(v_c.service_ids) = 0 or s.id = any (v_c.service_ids));
  if v_eligible = 0 and v_c.service_ids is not null and cardinality(v_c.service_ids) > 0
     and not exists (select 1 from unnest(p_service_ids) x where x = any (v_c.service_ids)) then
    return query select v_c.id, v_c.code, 0, v_total, v_total, 'CUPOM_NAO_APLICAVEL'; return;
  end if;
  if v_eligible < v_c.min_price_cents then
    return query select v_c.id, v_c.code, 0, v_total, v_total, 'CUPOM_VALOR_MINIMO'; return;
  end if;

  if v_c.max_uses is not null then
    select count(*) into v_used from public.appointments a where a.coupon_id = v_c.id and a.status <> 'cancelled';
    if v_used >= v_c.max_uses then
      return query select v_c.id, v_c.code, 0, v_total, v_total, 'CUPOM_ESGOTADO'; return;
    end if;
  end if;
  if v_c.once_per_client and p_phone is not null and exists (
    select 1 from public.appointments a join public.clients cl on cl.id = a.client_id
     where a.coupon_id = v_c.id and a.status <> 'cancelled' and cl.phone = p_phone
       -- Cupom de aniversário: "1 vez por cliente" vale por ano.
       and (not v_c.birthday_week_only or a.starts_at > now() - interval '300 days')
  ) then
    return query select v_c.id, v_c.code, 0, v_total, v_total, 'CUPOM_JA_UTILIZADO'; return;
  end if;

  v_discount := case when v_c.discount_type = 'percent' then round(v_eligible * public.coupon_value_for(v_c.id, p_service_ids) / 100.0) else public.coupon_value_for(v_c.id, p_service_ids) end;
  v_discount := least(v_discount, v_eligible);
  return query select v_c.id, v_c.code, v_discount, v_total, v_total - v_discount, null::text;
end;
$$;

create or replace function public.create_online_booking_v6(
  p_business_id uuid, p_service_ids uuid[], p_starts_at timestamptz, p_full_name text, p_phone text,
  p_email text, p_marketing_consent boolean, p_client_message text, p_manage_token_hash text,
  p_coupon_code text default null, p_offer_ids uuid[] default null, p_referral_code text default null,
  p_birthday date default null
) returns table (appointment_id uuid, reference_code text, status public.appointment_status)
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform set_config('app.declared_birthday', coalesce(p_birthday::text, ''), true);
  return query select * from public.create_online_booking_v5(p_business_id, p_service_ids, p_starts_at, p_full_name, p_phone,
    p_email, p_marketing_consent, p_client_message, p_manage_token_hash, p_coupon_code, p_offer_ids, p_referral_code);
end;
$$;
revoke all on function public.create_online_booking_v6(uuid, uuid[], timestamptz, text, text, text, boolean, text, text, text, uuid[], text, date) from public, anon, authenticated;
grant execute on function public.create_online_booking_v6(uuid, uuid[], timestamptz, text, text, text, boolean, text, text, text, uuid[], text, date) to service_role;
