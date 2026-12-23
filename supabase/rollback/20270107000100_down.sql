-- Desfaz a migração 20270107000100 (restaura as funções anteriores).
drop trigger if exists appointments_gift_validity on public.appointments;
drop function if exists public.appointments_gift_validity();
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

create or replace function public.gift_card_apply(p_appointment_id uuid, p_code text)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare v_a public.appointments%rowtype; v_g public.gift_cards%rowtype; v_amt integer; v_cap integer;
begin
  select * into v_a from public.appointments a where a.id = p_appointment_id for update;
  if not found then raise exception 'NAO_ENCONTRADO' using errcode = 'P0001'; end if;
  if coalesce(auth.role(), '') = 'authenticated' and not public.is_member(v_a.business_id) then
    raise exception 'NAO_ENCONTRADO' using errcode = 'P0001';
  end if;
  if v_a.status not in ('pending', 'confirmed', 'in_progress') then raise exception 'VALE_STATUS' using errcode = 'P0001'; end if;
  select * into v_g from public.gift_cards g
   where g.business_id = v_a.business_id and g.code = upper(trim(p_code)) for update;
  if not found then raise exception 'VALE_INVALIDO' using errcode = 'P0001'; end if;
  if v_g.status = 'aguardando' then raise exception 'VALE_NAO_PAGO' using errcode = 'P0001'; end if;
  if v_g.status <> 'ativo' or v_g.balance_cents <= 0 then raise exception 'VALE_USADO' using errcode = 'P0001'; end if;
  if v_g.expires_at is not null and v_g.expires_at < now() then raise exception 'VALE_VENCIDO' using errcode = 'P0001'; end if;
  if exists (select 1 from public.gift_card_redemptions r where r.appointment_id = p_appointment_id and r.gift_card_id = v_g.id and r.reversed_at is null) then
    raise exception 'VALE_JA_APLICADO' using errcode = 'P0001';
  end if;
  if v_g.kind = 'procedimento' and cardinality(v_g.service_ids) > 0 then
    select coalesce(sum(s.price_cents), 0) into v_cap from public.services s
     where s.id = any (v_g.service_ids) and public.loyalty_appointment_has_reward(p_appointment_id, s.id);
    if v_cap <= 0 then raise exception 'VALE_SEM_PROCEDIMENTO' using errcode = 'P0001'; end if;
  end if;
  v_amt := least(v_g.balance_cents, greatest(v_a.price_cents, 0), coalesce(v_cap, v_g.balance_cents));
  if v_amt <= 0 then raise exception 'VALE_SEM_VALOR' using errcode = 'P0001'; end if;
  update public.appointments
     set price_cents = v_a.price_cents - v_amt,
         original_price_cents = coalesce(v_a.original_price_cents, v_a.price_cents),
         gift_card_discount_cents = v_a.gift_card_discount_cents + v_amt
   where id = p_appointment_id;
  insert into public.gift_card_redemptions (business_id, gift_card_id, appointment_id, amount_cents)
  values (v_a.business_id, v_g.id, p_appointment_id, v_amt);
  update public.gift_cards
     set balance_cents = balance_cents - v_amt,
         status = case when balance_cents - v_amt <= 0 then 'usado' else 'ativo' end
   where id = v_g.id;
  perform public.loyalty_refresh_deposit(p_appointment_id);
  return v_amt;
end;
$$;

drop function if exists public.has_previous_booking(uuid, text, text);
drop function if exists public.normalize_coupon_code(text);
drop function if exists public.coupon_period(date, date, timestamptz, text);
alter table public.coupons drop column if exists combo_discount_value, drop column if exists first_booking_only, drop column if exists is_public;
alter table public.gift_cards drop column if exists reminder_sent_at, drop column if exists refunded_at, drop column if exists refund_cents;
alter table public.gift_card_redemptions drop column if exists service_ids;
