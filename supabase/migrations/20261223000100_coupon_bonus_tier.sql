-- =====================================================================
-- Cupom com desconto maior em pacote (ex.: MESDAMULHER: 10% normal e 15% quando
-- a cliente fecha um combo + outro procedimento avulso).
--   coupons.bonus_condition: 'combo_mais_avulso' (ao menos 1 combo e 1 procedimento
--     que não é combo) ou 'min_procedimentos' (bonus_min_services ou mais procedimentos);
--   coupons.bonus_discount_value: desconto maior, no mesmo tipo do cupom (% ou R$).
-- =====================================================================
alter table public.coupons
  add column if not exists bonus_condition text check (bonus_condition is null or bonus_condition in ('combo_mais_avulso', 'min_procedimentos')),
  add column if not exists bonus_discount_value integer check (bonus_discount_value is null or bonus_discount_value > 0),
  add column if not exists bonus_min_services integer check (bonus_min_services is null or bonus_min_services between 2 and 10);
alter table public.coupons drop constraint if exists coupons_bonus_percent_check;
alter table public.coupons add constraint coupons_bonus_percent_check
  check (discount_type <> 'percent' or bonus_discount_value is null or bonus_discount_value <= 100);

-- Valor do desconto que vale para esta combinação de procedimentos (normal ou o maior).
create or replace function public.coupon_value_for(p_coupon_id uuid, p_service_ids uuid[])
returns integer
language sql stable security definer set search_path = '' as $$
  select case
    when c.bonus_condition is null or c.bonus_discount_value is null then c.discount_value
    when c.bonus_condition = 'combo_mais_avulso'
         and exists (select 1 from public.services s where s.id = any (coalesce(p_service_ids, '{}')) and s.is_combo)
         and exists (select 1 from public.services s where s.id = any (coalesce(p_service_ids, '{}')) and not s.is_combo)
      then greatest(c.bonus_discount_value, c.discount_value)
    when c.bonus_condition = 'min_procedimentos'
         and (select count(distinct x) from unnest(coalesce(p_service_ids, '{}')) x) >= coalesce(c.bonus_min_services, 2)
      then greatest(c.bonus_discount_value, c.discount_value)
    else c.discount_value
  end
  from public.coupons c where c.id = p_coupon_id;
$$;
revoke all on function public.coupon_value_for(uuid, uuid[]) from public, anon;
grant execute on function public.coupon_value_for(uuid, uuid[]) to authenticated, service_role;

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
  ) then
    return query select v_c.id, v_c.code, 0, v_total, v_total, 'CUPOM_JA_UTILIZADO'; return;
  end if;

  v_discount := case when v_c.discount_type = 'percent' then round(v_eligible * public.coupon_value_for(v_c.id, p_service_ids) / 100.0) else public.coupon_value_for(v_c.id, p_service_ids) end;
  v_discount := least(v_discount, v_eligible);
  return query select v_c.id, v_c.code, v_discount, v_total, v_total - v_discount, null::text;
end;
$$;

create or replace function public.admin_save_appointment_v3(
  p_business_id uuid,
  p_appointment_id uuid,
  p_service_id uuid,
  p_client_id uuid,
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_status public.appointment_status,
  p_price_cents integer,
  p_notes text,
  p_allow_outside_hours boolean,
  p_coupon_code text default null,
  p_extra_service_ids uuid[] default null
) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid;
  v_prev_code text;
  v_code text;
  v_a public.appointments%rowtype;
  v_c public.coupons%rowtype;
  v_chk record;
  v_phone text;
  v_disc integer;
  v_ids uuid[];
begin
  if not public.is_member(p_business_id) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;

  if p_appointment_id is not null then
    select a.coupon_code into v_prev_code from public.appointments a
     where a.id = p_appointment_id and a.business_id = p_business_id;
  end if;
  v_code := nullif(upper(trim(coalesce(p_coupon_code, ''))), '');

  v_id := public.admin_save_appointment_multi(p_business_id, p_appointment_id, p_service_id, p_client_id,
                                        p_professional_id, p_starts_at, p_status, p_price_cents,
                                        p_notes, p_allow_outside_hours, p_extra_service_ids);

  if v_code is not distinct from v_prev_code then
    return v_id;
  end if;

  select * into v_a from public.appointments a where a.id = v_id;

  if v_code is null then
    update public.appointments a
       set coupon_id = null, coupon_code = null, discount_cents = 0,
           original_price_cents = case when a.extras is not null or coalesce(a.referral_discount_cents, 0) > 0
                                       then a.original_price_cents end
     where a.id = v_id;
    return v_id;
  end if;

  -- Parceiro VIP (permuta): o cupom pode ser usado quantas vezes for preciso
  -- (não confere "uma vez por cliente"; as demais regras continuam valendo).
  select case when c.permuta then null else c.phone end into v_phone from public.clients c where c.id = v_a.client_id;
  v_ids := array[v_a.service_id] || coalesce((select array_agg((e->>'service_id')::uuid) from jsonb_array_elements(coalesce(v_a.extras, '[]'::jsonb)) e), '{}'::uuid[]);
  select * into v_chk from public.coupon_check_multi(p_business_id, v_code, v_ids, v_phone, true);
  if v_chk.error is not null then
    raise exception '%', v_chk.error using errcode = 'P0001';
  end if;

  select * into v_c from public.coupons c where c.id = v_chk.coupon_id;
  v_disc := case when v_c.discount_type = 'percent'
                 then round(v_a.price_cents * public.coupon_value_for(v_c.id, v_ids) / 100.0)::integer
                 else public.coupon_value_for(v_c.id, v_ids) end;
  v_disc := greatest(least(v_disc, v_a.price_cents), 0);

  update public.appointments a
     set coupon_id = v_c.id,
         coupon_code = v_c.code,
         discount_cents = v_disc,
         original_price_cents = a.price_cents,
         price_cents = a.price_cents - v_disc
   where a.id = v_id;

  return v_id;
end;
$$;
