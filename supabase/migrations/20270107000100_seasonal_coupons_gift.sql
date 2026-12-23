-- =====================================================================
-- Cupons sazonais (dois percentuais, primeiro agendamento, acentos) e
-- ajustes do vale-presente (validade, preço, lembrete, devolução).
-- Reversão: supabase/rollback/20270107000100_down.sql
-- =====================================================================
alter table public.coupons
  add column if not exists combo_discount_value integer check (combo_discount_value between 1 and 100),
  add column if not exists first_booking_only boolean not null default false,
  add column if not exists is_public boolean not null default false;

/** "mãe", " Mae " e "MAE" são o mesmo cupom. */
create or replace function public.normalize_coupon_code(p text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(upper(translate(coalesce(p, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
    'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')), '\s', '', 'g');
$$;

/** Já existe agendamento válido com este WhatsApp ou e-mail? (cancelado/expirado não conta) */
create or replace function public.has_previous_booking(p_business_id uuid, p_phone text, p_email text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.appointments a join public.clients c on c.id = a.client_id
     where a.business_id = p_business_id and a.status <> 'cancelled'
       and (c.phone = nullif(p_phone, '') or lower(c.email) = nullif(lower(trim(coalesce(p_email, ''))), ''))
  );
$$;
revoke execute on function public.has_previous_booking(uuid, text, text) from public, anon, authenticated;
grant execute on function public.has_previous_booking(uuid, text, text) to service_role;

/** Prazo do cupom num instante: começa às 00:00 da data inicial e termina às 23:59 da final (fuso do studio). */
create or replace function public.coupon_period(p_from date, p_until date, p_at timestamptz, p_tz text)
returns text language sql immutable set search_path = '' as $$
  select case when p_from is not null and (p_at at time zone p_tz)::date < p_from then 'CUPOM_NAO_COMECOU'
              when p_until is not null and (p_at at time zone p_tz)::date > p_until then 'CUPOM_ENCERRADO' end;
$$;

create or replace function public.coupon_check_multi(
  p_business_id uuid, p_code text, p_service_ids uuid[], p_phone text, p_lock boolean default false
) returns table (coupon_id uuid, code text, discount_cents integer, original_cents integer, final_cents integer, error text)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_c public.coupons%rowtype;
  v_total integer; v_eligible integer; v_tz text; v_period text; v_used integer; v_discount integer;
  v_code text := public.normalize_coupon_code(p_code);
begin
  select coalesce(sum(s.price_cents), 0)::int, count(*) into v_total, v_used
    from public.services s where s.id = any (coalesce(p_service_ids, '{}')) and s.business_id = p_business_id;
  if v_used = 0 or v_used <> cardinality(p_service_ids) then
    return query select null::uuid, null::text, 0, 0, 0, 'CUPOM_NAO_APLICAVEL'; return;
  end if;

  if p_lock then
    select * into v_c from public.coupons c where c.business_id = p_business_id and c.code = v_code for update;
  else
    select * into v_c from public.coupons c where c.business_id = p_business_id and c.code = v_code;
  end if;
  if not found or not v_c.active then
    return query select null::uuid, null::text, 0, v_total, v_total, 'CUPOM_INVALIDO'; return;
  end if;

  select b.timezone into v_tz from public.businesses b where b.id = p_business_id;
  v_period := public.coupon_period(v_c.valid_from, v_c.valid_until, now(), v_tz);
  if v_period is not null then
    return query select v_c.id, v_c.code, 0, v_total, v_total, v_period; return;
  end if;

  if v_c.first_booking_only and public.has_previous_booking(p_business_id, p_phone, current_setting('app.booking_email', true)) then
    return query select v_c.id, v_c.code, 0, v_total, v_total, 'CUPOM_SO_PRIMEIRO'; return;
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
       and (not v_c.birthday_week_only or a.starts_at > now() - interval '300 days')
  ) then
    return query select v_c.id, v_c.code, 0, v_total, v_total, 'CUPOM_JA_UTILIZADO'; return;
  end if;

  if v_c.discount_type = 'percent' and v_c.combo_discount_value is not null then
    -- Percentual por item: combo usa o percentual de combo; avulso, o normal.
    select coalesce(sum(round(s.price_cents * (case when s.is_combo then v_c.combo_discount_value else v_c.discount_value end) / 100.0)), 0)::int
      into v_discount from public.services s
     where s.id = any (p_service_ids) and s.business_id = p_business_id
       and (v_c.service_ids is null or cardinality(v_c.service_ids) = 0 or s.id = any (v_c.service_ids));
  else
    v_discount := case when v_c.discount_type = 'percent' then round(v_eligible * public.coupon_value_for(v_c.id, p_service_ids) / 100.0) else public.coupon_value_for(v_c.id, p_service_ids) end;
  end if;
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
  perform set_config('app.booking_email', coalesce(p_email, ''), true);
  return query select * from public.create_online_booking_v5(p_business_id, p_service_ids, p_starts_at, p_full_name, p_phone,
    p_email, p_marketing_consent, p_client_message, p_manage_token_hash, p_coupon_code, p_offer_ids, p_referral_code);
end;
$$;

-- ---------------------------------------------------------------------
-- Vale-presente
-- ---------------------------------------------------------------------
alter table public.gift_cards
  add column if not exists reminder_sent_at timestamptz,
  add column if not exists refunded_at timestamptz,
  add column if not exists refund_cents integer check (refund_cents >= 0);
alter table public.gift_card_redemptions add column if not exists service_ids uuid[] not null default '{}';

create or replace function public.gift_card_apply(p_appointment_id uuid, p_code text)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_a public.appointments%rowtype; v_g public.gift_cards%rowtype; v_amt integer; v_cap integer;
  v_used uuid[] := '{}'; v_covered uuid[] := '{}'; v_left integer; v_new_balance integer;
begin
  select * into v_a from public.appointments a where a.id = p_appointment_id for update;
  if not found then raise exception 'NAO_ENCONTRADO' using errcode = 'P0001'; end if;
  if coalesce(auth.role(), '') = 'authenticated' and not public.is_member(v_a.business_id) then
    raise exception 'NAO_ENCONTRADO' using errcode = 'P0001';
  end if;
  if v_a.status not in ('pending', 'confirmed', 'in_progress') then raise exception 'VALE_STATUS' using errcode = 'P0001'; end if;
  if v_a.coupon_id is not null then raise exception 'VALE_COM_CUPOM' using errcode = 'P0001'; end if;
  select * into v_g from public.gift_cards g
   where g.business_id = v_a.business_id and g.code = upper(trim(p_code)) for update;
  if not found then raise exception 'VALE_INVALIDO' using errcode = 'P0001'; end if;
  if v_g.status = 'aguardando' then raise exception 'VALE_NAO_PAGO' using errcode = 'P0001'; end if;
  if v_g.status <> 'ativo' or v_g.balance_cents <= 0 then raise exception 'VALE_USADO' using errcode = 'P0001'; end if;
  if v_g.expires_at is not null and v_g.expires_at < now() then raise exception 'VALE_VENCIDO' using errcode = 'P0001'; end if;
  -- O atendimento precisa acontecer dentro da validade (o dia final conta inteiro).
  if v_g.expires_at is not null and (select (v_a.starts_at at time zone b.timezone)::date > (v_g.expires_at at time zone b.timezone)::date
        from public.businesses b where b.id = v_a.business_id) then
    raise exception 'VALE_FORA_VALIDADE' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.gift_card_redemptions r where r.appointment_id = p_appointment_id and r.gift_card_id = v_g.id and r.reversed_at is null) then
    raise exception 'VALE_JA_APLICADO' using errcode = 'P0001';
  end if;
  if v_g.kind = 'procedimento' and cardinality(v_g.service_ids) > 0 then
    select coalesce(array_agg(x), '{}') into v_used
      from public.gift_card_redemptions r, unnest(r.service_ids) x where r.gift_card_id = v_g.id and r.reversed_at is null;
    -- Vale o preço de HOJE do que foi presenteado: se o procedimento subir, continua coberto.
    select coalesce(array_agg(s.id), '{}'), coalesce(sum(s.price_cents), 0) into v_covered, v_cap from public.services s
     where s.id = any (v_g.service_ids) and not (s.id = any (v_used)) and public.loyalty_appointment_has_reward(p_appointment_id, s.id);
    if cardinality(v_covered) = 0 then raise exception 'VALE_SEM_PROCEDIMENTO' using errcode = 'P0001'; end if;
    v_amt := least(greatest(v_a.price_cents, 0), v_cap);
    select count(*) into v_left from unnest(v_g.service_ids) x where not (x = any (v_used || v_covered));
    v_new_balance := case when v_left = 0 then 0 else greatest(1, v_g.balance_cents - v_amt) end;
  else
    v_amt := least(v_g.balance_cents, greatest(v_a.price_cents, 0));
    v_new_balance := v_g.balance_cents - v_amt;
  end if;
  if v_amt <= 0 then raise exception 'VALE_SEM_VALOR' using errcode = 'P0001'; end if;
  update public.appointments
     set price_cents = v_a.price_cents - v_amt,
         original_price_cents = coalesce(v_a.original_price_cents, v_a.price_cents),
         gift_card_discount_cents = v_a.gift_card_discount_cents + v_amt
   where id = p_appointment_id;
  insert into public.gift_card_redemptions (business_id, gift_card_id, appointment_id, amount_cents, service_ids)
  values (v_a.business_id, v_g.id, p_appointment_id, v_amt, v_covered);
  update public.gift_cards
     set balance_cents = v_new_balance, status = case when v_new_balance <= 0 then 'usado' else 'ativo' end
   where id = v_g.id;
  perform public.loyalty_refresh_deposit(p_appointment_id);
  return v_amt;
end;
$$;

/** Remarcar para depois da validade do vale não é permitido (o painel pode prorrogar o vale). */
create or replace function public.appointments_gift_validity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.starts_at is distinct from old.starts_at and new.gift_card_discount_cents > 0 and exists (
    select 1 from public.gift_card_redemptions r
      join public.gift_cards g on g.id = r.gift_card_id
      join public.businesses b on b.id = new.business_id
     where r.appointment_id = new.id and r.reversed_at is null and g.expires_at is not null
       and (new.starts_at at time zone b.timezone)::date > (g.expires_at at time zone b.timezone)::date
  ) then
    raise exception 'VALE_FORA_VALIDADE' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger appointments_gift_validity before update of starts_at on public.appointments
  for each row execute function public.appointments_gift_validity();
