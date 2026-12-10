-- =====================================================================
-- Agendamento online com mais de um procedimento (ex.: Virilha + Buço),
-- sem precisar de combo cadastrado. O 1º procedimento escolhido fica em
-- appointments.service_id; os demais vão em appointments.extras com
-- "kind": "servico" (as ofertas continuam com "offer_id").
-- Preço = soma dos procedimentos; duração = soma das durações.
-- Com horário fixo (ex.: 1 hora), 1 procedimento ocupa 1 bloco (como antes);
-- 2 ou mais ocupam quantos blocos forem necessários para a soma das durações.
-- O sinal (50%) continua sendo calculado sobre o valor final (gatilho existente),
-- então a cobrança da InfinitePay já sai com o total certo.
-- =====================================================================

-- Quantos procedimentos extras ("kind" = "servico") um agendamento tem.
create or replace function public.extras_service_count(p_extras jsonb)
returns integer language sql immutable set search_path = '' as $$
  select coalesce((select count(*)::int from jsonb_array_elements(case when jsonb_typeof(p_extras) = 'array' then p_extras else '[]'::jsonb end) e
                    where e->>'kind' = 'servico'), 0);
$$;

-- Minutos ocupados na agenda para N procedimentos somando p_natural minutos.
create or replace function public.booking_block_minutes_multi(p_business_id uuid, p_natural_minutes integer, p_count integer)
returns integer
language sql stable security definer set search_path = '' as $$
  select case
    when coalesce(p_count, 1) <= 1 then public.booking_block_minutes(p_business_id, p_natural_minutes)
    else coalesce(
      (select greatest(bs.fixed_slot_minutes, (ceil(p_natural_minutes::numeric / bs.fixed_slot_minutes) * bs.fixed_slot_minutes)::int)
         from public.booking_settings bs where bs.business_id = p_business_id and bs.fixed_slot_minutes is not null),
      p_natural_minutes)
  end;
$$;

-- Horários livres para uma lista de procedimentos (1 a 5, mesma profissional).
create or replace function public.get_available_slots_v3(
  p_business_id uuid,
  p_service_ids uuid[],
  p_day date,
  p_extra_minutes integer default 0,
  p_exclude_appointment_id uuid default null,
  p_online boolean default true
) returns table (slot_start timestamptz, slot_end timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text;
  v_settings public.booking_settings%rowtype;
  v_prof uuid;
  v_count integer;
  v_found integer;
  v_minutes integer;
  v_prep integer;
  v_buffer integer;
  v_open time; v_close time; v_is_open boolean;
  v_special public.special_days%rowtype;
  v_cursor timestamptz; v_day_end timestamptz;
  v_step interval; v_dur interval;
  v_min_start timestamptz;
  v_today date;
begin
  if coalesce(auth.role(), '') = 'authenticated' and not public.is_member(p_business_id) then return; end if;
  v_count := coalesce(cardinality(p_service_ids), 0);
  if v_count < 1 or v_count > 5 then return; end if;
  if (select count(distinct x) from unnest(p_service_ids) x) <> v_count then return; end if;

  select b.timezone into v_tz from public.businesses b where b.id = p_business_id;
  if v_tz is null then return; end if;

  select count(*), coalesce(sum(s.duration_minutes), 0), coalesce(max(s.prep_minutes), 0), coalesce(max(s.buffer_after_minutes), 0)
    into v_found, v_minutes, v_prep, v_buffer
    from public.services s
   where s.id = any (p_service_ids) and s.business_id = p_business_id and s.status = 'active'
     and (not p_online or s.show_online);
  if v_found <> v_count then return; end if;

  v_prof := public.service_professional(p_business_id, p_service_ids[1]);
  if v_prof is null then return; end if;
  if exists (select 1 from unnest(p_service_ids) x where public.service_professional(p_business_id, x) is distinct from v_prof) then return; end if;

  select * into v_settings from public.booking_settings bs where bs.business_id = p_business_id;
  v_step := make_interval(mins => coalesce(v_settings.fixed_slot_minutes, v_settings.slot_interval_minutes, 30));
  v_dur := make_interval(mins => public.booking_block_minutes_multi(p_business_id, v_minutes + greatest(coalesce(p_extra_minutes, 0), 0), v_count));
  v_today := (now() at time zone v_tz)::date;

  if p_online then
    if p_day < v_today or p_day > v_today + coalesce(v_settings.max_advance_days, 60) then return; end if;
    v_min_start := now() + make_interval(mins => coalesce(v_settings.min_advance_minutes, 0));
  else
    v_min_start := '-infinity';
  end if;

  select * into v_special from public.special_days sd where sd.professional_id = v_prof and sd.day = p_day;
  if found then
    if v_special.is_closed then return; end if;
    v_open := v_special.open_time; v_close := v_special.close_time;
  else
    select w.is_open, w.open_time, w.close_time into v_is_open, v_open, v_close
      from public.working_hours w where w.professional_id = v_prof and w.weekday = extract(dow from p_day)::int;
    if not coalesce(v_is_open, false) then return; end if;
  end if;

  v_cursor := (p_day + v_open) at time zone v_tz;
  v_day_end := (p_day + v_close) at time zone v_tz;

  while v_cursor + v_dur <= v_day_end loop
    if v_cursor >= v_min_start and public.check_slot(
         p_business_id, v_prof, v_cursor, v_cursor + v_dur,
         case when v_settings.fixed_slot_minutes is null then v_prep else 0 end,
         case when v_settings.fixed_slot_minutes is null then v_buffer else 0 end,
         p_exclude_appointment_id, true) is null then
      slot_start := v_cursor;
      slot_end := v_cursor + v_dur;
      return next;
    end if;
    v_cursor := v_cursor + v_step;
  end loop;
end;
$$;

-- v2 (um procedimento) passa a usar a v3: mesmo resultado de antes.
create or replace function public.get_available_slots_v2(
  p_business_id uuid,
  p_service_id uuid,
  p_day date,
  p_extra_minutes integer default 0,
  p_exclude_appointment_id uuid default null,
  p_online boolean default true
) returns table (slot_start timestamptz, slot_end timestamptz)
language sql stable security definer set search_path = '' as $$
  select * from public.get_available_slots_v3(p_business_id, array[p_service_id], p_day, p_extra_minutes, p_exclude_appointment_id, p_online);
$$;

create or replace function public.get_available_days_v3(
  p_business_id uuid,
  p_service_ids uuid[],
  p_from date,
  p_to date,
  p_extra_minutes integer default 0,
  p_exclude_appointment_id uuid default null
) returns setof date
language plpgsql stable security definer set search_path = '' as $$
declare d date;
begin
  if p_to - p_from > 62 then p_to := p_from + 62; end if;
  for d in select generate_series(p_from, p_to, interval '1 day')::date loop
    if exists (select 1 from public.get_available_slots_v3(p_business_id, p_service_ids, d, p_extra_minutes, p_exclude_appointment_id, true)) then
      return next d;
    end if;
  end loop;
end;
$$;

-- Cupom para vários procedimentos: vale sobre a soma dos procedimentos em que o
-- cupom pode ser usado (todos, ou só os escolhidos no cadastro do cupom).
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

  v_discount := case when v_c.discount_type = 'percent' then round(v_eligible * v_c.discount_value / 100.0) else v_c.discount_value end;
  v_discount := least(v_discount, v_eligible);
  return query select v_c.id, v_c.code, v_discount, v_total, v_total - v_discount, null::text;
end;
$$;

-- Prévia do desconto de indicação sobre a soma dos procedimentos.
create or replace function public.referral_preview_multi(
  p_business_id uuid, p_service_ids uuid[], p_phone text, p_email text, p_code text default null
) returns table (kind text, discount_cents integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_price integer; v_n integer; v_client public.clients%rowtype; v_reward public.referral_rewards%rowtype;
  v_prog public.referral_programs%rowtype; v_exists boolean; v_referrer uuid;
begin
  select coalesce(sum(s.price_cents), 0)::int, count(*) into v_price, v_n
    from public.services s where s.id = any (coalesce(p_service_ids, '{}')) and s.business_id = p_business_id;
  if v_n = 0 or v_n <> cardinality(p_service_ids) then return; end if;
  select * into v_prog from public.referral_programs p where p.business_id = p_business_id;
  select * into v_client from public.clients c
   where c.business_id = p_business_id and c.phone = p_phone
     and nullif(trim(coalesce(p_email, '')), '') is not null and lower(c.email) = lower(trim(p_email));
  if found then
    select * into v_reward from public.referral_rewards r
     where r.client_id = v_client.id and r.status = 'available' and (r.expires_at is null or r.expires_at > now())
     order by r.created_at limit 1;
    if found then
      return query select 'reward'::text, public.referral_discount(v_reward.discount_type, v_reward.discount_value, v_price);
    end if;
    return;
  end if;
  if nullif(trim(coalesce(p_code, '')), '') is null or not coalesce(v_prog.enabled, false) or coalesce(v_prog.friend_value, 0) = 0 then return; end if;
  select exists (
    select 1 from public.clients c where c.business_id = p_business_id
       and (c.phone = p_phone or (nullif(trim(coalesce(p_email, '')), '') is not null and lower(c.email) = lower(trim(p_email))))
  ) into v_exists;
  if v_exists then return; end if;
  select c.id into v_referrer from public.clients c
   where c.business_id = p_business_id and c.referral_code = upper(trim(p_code)) and c.blocked_at is null;
  if v_referrer is null then return; end if;
  return query select 'friend'::text, public.referral_discount(v_prog.friend_type, v_prog.friend_value, v_price);
end;
$$;

create or replace function public.create_online_booking_v5(
  p_business_id uuid, p_service_ids uuid[], p_starts_at timestamptz, p_full_name text, p_phone text,
  p_email text, p_marketing_consent boolean, p_client_message text, p_manage_token_hash text,
  p_coupon_code text default null,
  p_offer_ids uuid[] default null,
  p_referral_code text default null
) returns table (appointment_id uuid, reference_code text, status public.appointment_status)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_settings public.booking_settings%rowtype;
  v_service public.services%rowtype;
  v_prog public.referral_programs%rowtype;
  v_tz text; v_prof uuid; v_client_id uuid; v_active integer;
  v_status public.appointment_status; v_ref text; v_id uuid;
  v_coupon record;
  v_price integer;
  v_offer_ids uuid[];
  v_found integer := 0;
  v_extra_min integer := 0;
  v_extra_price integer := 0;
  v_extra_list integer := 0;
  v_extra_names text;
  v_extras jsonb;
  v_duration integer;
  v_was_client boolean;
  v_referrer uuid;
  v_reward public.referral_rewards%rowtype;
  v_ref_discount integer := 0;
  v_reward_id uuid;
  p_service_id uuid;
  v_count integer;
  v_more_ids uuid[];
  v_more_found integer := 0;
  v_more_min integer := 0;
  v_more_price integer := 0;
  v_more_names text;
  v_more jsonb;
  v_block integer;
begin
  v_count := coalesce(cardinality(p_service_ids), 0);
  if v_count < 1 or v_count > 5 or (select count(distinct x) from unnest(p_service_ids) x) <> v_count then
    raise exception 'SERVICO_INDISPONIVEL' using errcode = 'P0001';
  end if;
  p_service_id := p_service_ids[1];
  v_more_ids := p_service_ids[2:];
  select * into v_settings from public.booking_settings bs where bs.business_id = p_business_id;
  if not found or not v_settings.online_enabled then
    raise exception 'AGENDAMENTO_DESATIVADO' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.clients c
     where c.business_id = p_business_id and c.blocked_at is not null
       and (c.phone = p_phone or (nullif(trim(coalesce(p_email, '')), '') is not null and lower(c.email) = lower(trim(p_email))))
  ) then
    raise exception 'CLIENTE_BLOQUEADO' using errcode = 'P0001';
  end if;

  select b.timezone into v_tz from public.businesses b where b.id = p_business_id;
  select * into v_service from public.services s
   where s.id = p_service_id and s.business_id = p_business_id and s.status = 'active' and s.show_online;
  if not found then raise exception 'SERVICO_INDISPONIVEL' using errcode = 'P0001'; end if;
  v_prof := public.service_professional(p_business_id, p_service_id);
  if v_prof is null then raise exception 'SERVICO_INDISPONIVEL' using errcode = 'P0001'; end if;

  select array_agg(distinct x) into v_offer_ids from unnest(coalesce(p_offer_ids, '{}'::uuid[])) x;
  if v_offer_ids is not null and cardinality(v_offer_ids) > 0 then
    select count(*), coalesce(sum(s.duration_minutes), 0), coalesce(sum(o.offer_price_cents), 0),
           coalesce(sum(s.price_cents), 0),
           string_agg(s.name, ' + ' order by o.sort_order, s.name),
           jsonb_agg(jsonb_build_object(
             'offer_id', o.id, 'service_id', s.id, 'name', s.name,
             'price_cents', o.offer_price_cents, 'original_price_cents', s.price_cents,
             'duration_minutes', s.duration_minutes) order by o.sort_order, s.name)
      into v_found, v_extra_min, v_extra_price, v_extra_list, v_extra_names, v_extras
      from public.service_offers o
      join public.services s on s.id = o.offer_service_id and s.business_id = o.business_id
     where o.business_id = p_business_id and o.service_id = p_service_id and o.active
       and s.status = 'active' and o.id = any (v_offer_ids);
    if v_found <> cardinality(v_offer_ids) then
      raise exception 'OFERTA_INDISPONIVEL' using errcode = 'P0001';
    end if;
  end if;
  -- Procedimentos adicionais (escolhidos pela cliente, preço cheio)
  if cardinality(v_more_ids) > 0 then
    if cardinality(v_offer_ids) > 0 then raise exception 'OFERTA_INDISPONIVEL' using errcode = 'P0001'; end if;
    select count(*), coalesce(sum(s.duration_minutes), 0), coalesce(sum(s.price_cents), 0),
           string_agg(s.name, ' + ' order by array_position(v_more_ids, s.id)),
           jsonb_agg(jsonb_build_object(
             'kind', 'servico', 'service_id', s.id, 'name', s.name,
             'price_cents', s.price_cents, 'original_price_cents', s.price_cents,
             'duration_minutes', s.duration_minutes) order by array_position(v_more_ids, s.id))
      into v_more_found, v_more_min, v_more_price, v_more_names, v_more
      from public.services s
     where s.business_id = p_business_id and s.id = any (v_more_ids) and s.status = 'active' and s.show_online;
    if v_more_found <> cardinality(v_more_ids) then raise exception 'SERVICO_INDISPONIVEL' using errcode = 'P0001'; end if;
    if exists (select 1 from unnest(v_more_ids) x where public.service_professional(p_business_id, x) is distinct from v_prof) then
      raise exception 'SERVICO_INDISPONIVEL' using errcode = 'P0001';
    end if;
    v_extra_names := v_more_names;
    v_extras := v_more;
  end if;
  v_duration := v_service.duration_minutes + v_extra_min + v_more_min;
  v_block := public.booking_block_minutes_multi(p_business_id, v_duration, v_count);

  perform pg_advisory_xact_lock(hashtextextended('agenda:' || v_prof::text, 0));
  if not exists (
    select 1 from public.get_available_slots_v3(p_business_id, p_service_ids, (p_starts_at at time zone v_tz)::date, v_extra_min, null, true) gs
     where gs.slot_start = p_starts_at
  ) then
    raise exception 'HORARIO_INDISPONIVEL' using errcode = 'P0001';
  end if;

  v_price := v_service.price_cents + v_more_price;
  select null::uuid as coupon_id, null::text as code, 0 as discount_cents into v_coupon;
  if nullif(trim(coalesce(p_coupon_code, '')), '') is not null then
    select * into v_coupon from public.coupon_check_multi(p_business_id, p_coupon_code, p_service_ids, p_phone, true);
    if v_coupon.error is not null then
      raise exception '%', v_coupon.error using errcode = 'P0001';
    end if;
    v_price := v_coupon.final_cents;
  end if;

  -- Já era cliente? (pelo WhatsApp ou e-mail) — a indicação só vale para clientes novas.
  select exists (
    select 1 from public.clients c where c.business_id = p_business_id
       and (c.phone = p_phone or (nullif(trim(coalesce(p_email, '')), '') is not null and lower(c.email) = lower(trim(p_email))))
  ) into v_was_client;
  select * into v_prog from public.referral_programs p where p.business_id = p_business_id;
  if not v_was_client and coalesce(v_prog.enabled, false) and nullif(trim(coalesce(p_referral_code, '')), '') is not null then
    select c.id into v_referrer from public.clients c
     where c.business_id = p_business_id and c.referral_code = upper(trim(p_referral_code))
       and c.blocked_at is null and c.phone <> p_phone
       and (nullif(trim(coalesce(p_email, '')), '') is null or c.email is null or lower(c.email) <> lower(trim(p_email)));
  end if;

  insert into public.clients (business_id, full_name, phone, email, privacy_accepted_at, marketing_consent, marketing_consent_at, source, referred_by_client_id)
  values (p_business_id, p_full_name, p_phone, nullif(p_email, ''), now(), coalesce(p_marketing_consent, false),
          case when p_marketing_consent then now() end, 'online', v_referrer)
  on conflict (business_id, phone) do update
     set email = coalesce(public.clients.email, excluded.email),
         privacy_accepted_at = now(),
         marketing_consent = public.clients.marketing_consent or excluded.marketing_consent,
         marketing_consent_at = case when excluded.marketing_consent and not public.clients.marketing_consent
                                     then now() else public.clients.marketing_consent_at end
  returning id into v_client_id;
  select count(*) into v_active from public.appointments a
   where a.client_id = v_client_id and a.starts_at > now() and a.status in ('pending', 'confirmed');
  if v_active >= v_settings.max_active_bookings_per_client then
    raise exception 'LIMITE_DE_AGENDAMENTOS' using errcode = 'P0001';
  end if;

  -- Descontos de indicação (não acumulam com cupom)
  if v_coupon.coupon_id is null then
    if v_referrer is not null and coalesce(v_prog.friend_value, 0) > 0 then
      v_ref_discount := public.referral_discount(v_prog.friend_type, v_prog.friend_value, v_price);
    elsif v_was_client then
      select * into v_reward from public.referral_rewards r
       where r.client_id = v_client_id and r.status = 'available' and (r.expires_at is null or r.expires_at > now())
       order by r.created_at limit 1 for update;
      if found then
        v_ref_discount := public.referral_discount(v_reward.discount_type, v_reward.discount_value, v_price);
        v_reward_id := v_reward.id;
      end if;
    end if;
  end if;

  v_status := case when v_settings.auto_confirm then 'confirmed' else 'pending' end;
  v_ref := public.new_reference_code();
  begin
    insert into public.appointments (
      business_id, professional_id, service_id, client_id, starts_at, ends_at,
      prep_minutes, buffer_after_minutes, status, source, reference_code, manage_token_hash,
      service_name, price_cents, duration_minutes, client_message, confirmed_at,
      coupon_id, coupon_code, discount_cents, original_price_cents, extras,
      referral_discount_cents, referral_reward_id
    ) values (
      p_business_id, v_prof, v_service.id, v_client_id, p_starts_at,
      p_starts_at + make_interval(mins => v_block),
      case when v_settings.fixed_slot_minutes is null then (select max(s.prep_minutes) from public.services s where s.id = any (p_service_ids)) else 0 end,
      case when v_settings.fixed_slot_minutes is null then (select max(s.buffer_after_minutes) from public.services s where s.id = any (p_service_ids)) else 0 end, v_status, 'online', v_ref, p_manage_token_hash,
      case when v_extra_names is null then v_service.name else v_service.name || ' + ' || v_extra_names end,
      v_price - v_ref_discount + v_extra_price, v_duration, nullif(p_client_message, ''),
      case when v_status = 'confirmed' then now() end,
      v_coupon.coupon_id, v_coupon.code, coalesce(v_coupon.discount_cents, 0),
      case when v_coupon.coupon_id is not null or v_extras is not null or v_ref_discount > 0 then v_service.price_cents + v_more_price + v_extra_list end,
      v_extras, v_ref_discount, v_reward_id
    ) returning id into v_id;
  exception when exclusion_violation then
    raise exception 'HORARIO_INDISPONIVEL' using errcode = 'P0001';
  end;

  if v_reward_id is not null then
    update public.referral_rewards set status = 'used', used_appointment_id = v_id, used_at = now() where id = v_reward_id;
  end if;
  if v_referrer is not null then
    insert into public.referrals (business_id, referrer_client_id, referred_client_id, appointment_id)
    values (p_business_id, v_referrer, v_client_id, v_id)
    on conflict (business_id, referred_client_id) do nothing;
  end if;

  return query select v_id, v_ref, v_status;
end;
$$;
-- Reagendar pelo link: considera todos os procedimentos do agendamento.
create or replace function public.reschedule_booking_by_token(p_token_hash text, p_new_start timestamptz)
returns table (appointment_id uuid, status public.appointment_status, starts_at timestamptz)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_appt public.appointments%rowtype;
  v_settings public.booking_settings%rowtype;
  v_tz text;
  v_service public.services%rowtype;
  v_status public.appointment_status;
  v_ids uuid[];
  v_svc_minutes integer;
begin
  select * into v_appt from public.appointments a where a.manage_token_hash = p_token_hash;
  if not found then raise exception 'NAO_ENCONTRADO' using errcode = 'P0001'; end if;

  perform pg_advisory_xact_lock(hashtextextended('agenda:' || v_appt.professional_id::text, 0));
  select * into v_appt from public.appointments a where a.id = v_appt.id for update;

  select * into v_settings from public.booking_settings bs where bs.business_id = v_appt.business_id;
  select b.timezone into v_tz from public.businesses b where b.id = v_appt.business_id;

  if v_appt.status not in ('pending', 'confirmed') then raise exception 'STATUS_NAO_PERMITE' using errcode = 'P0001'; end if;
  if not v_settings.allow_client_reschedule then raise exception 'REAGENDAMENTO_DESATIVADO' using errcode = 'P0001'; end if;
  if v_appt.starts_at - now() < make_interval(hours => v_settings.reschedule_min_hours) then
    raise exception 'PRAZO_ENCERRADO' using errcode = 'P0001';
  end if;
  if v_appt.service_id is null then raise exception 'SERVICO_INDISPONIVEL' using errcode = 'P0001'; end if;

  select * into v_service from public.services s where s.id = v_appt.service_id;
  -- Procedimentos do agendamento: o principal + os adicionais (extras "servico").
  v_ids := array[v_appt.service_id] || coalesce((
    select array_agg((e->>'service_id')::uuid) from jsonb_array_elements(coalesce(v_appt.extras, '[]'::jsonb)) e
     where e->>'kind' = 'servico'), '{}'::uuid[]);
  select coalesce(sum(s.duration_minutes), 0) into v_svc_minutes from public.services s where s.id = any (v_ids);

  if not exists (
    select 1 from public.get_available_slots_v3(v_appt.business_id, v_ids,
                  (p_new_start at time zone v_tz)::date,
                  greatest(v_appt.duration_minutes - v_svc_minutes, 0),
                  v_appt.id, true) gs
     where gs.slot_start = p_new_start
  ) then
    raise exception 'HORARIO_INDISPONIVEL' using errcode = 'P0001';
  end if;

  v_status := case when v_settings.auto_confirm then 'confirmed' else 'pending' end;

  begin
    update public.appointments a
       set starts_at = p_new_start,
           ends_at = p_new_start + make_interval(mins => public.booking_block_minutes_multi(a.business_id, a.duration_minutes, cardinality(v_ids))),
           prep_minutes = case when v_settings.fixed_slot_minutes is null then a.prep_minutes else 0 end,
           buffer_after_minutes = case when v_settings.fixed_slot_minutes is null then a.buffer_after_minutes else 0 end,
           status = v_status,
           confirmed_at = case when v_status = 'confirmed' then now() else null end,
           reschedule_count = a.reschedule_count + 1
     where a.id = v_appt.id;
  exception when exclusion_violation then
    raise exception 'HORARIO_INDISPONIVEL' using errcode = 'P0001';
  end;

  return query select v_appt.id, v_status, p_new_start;
end;
$$;
-- Painel: ao editar um agendamento com vários procedimentos, mantém os blocos certos.
create or replace function public.admin_save_appointment(
  p_business_id uuid,
  p_appointment_id uuid,
  p_service_id uuid,
  p_client_id uuid,
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_status public.appointment_status,
  p_price_cents integer,
  p_notes text,
  p_allow_outside_hours boolean
) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_service public.services%rowtype;
  v_prof uuid;
  v_end timestamptz;
  v_problem text;
  v_id uuid;
  v_existing public.appointments%rowtype;
  v_keep_extras boolean := false;
  v_duration integer;
  v_name text;
  v_fixed integer;
  v_prep integer;
  v_buffer integer;
begin
  if not public.is_member(p_business_id) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;

  select * into v_service from public.services s where s.id = p_service_id and s.business_id = p_business_id;
  if not found then raise exception 'SERVICO_INDISPONIVEL' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.clients c where c.id = p_client_id and c.business_id = p_business_id) then
    raise exception 'CLIENTE_NAO_ENCONTRADA' using errcode = 'P0001';
  end if;

  v_prof := coalesce(p_professional_id, public.service_professional(p_business_id, p_service_id));
  if v_prof is null or not exists (select 1 from public.professionals p where p.id = v_prof and p.business_id = p_business_id) then
    raise exception 'PROFISSIONAL_INVALIDO' using errcode = 'P0001';
  end if;

  if p_appointment_id is not null then
    select * into v_existing from public.appointments a where a.id = p_appointment_id and a.business_id = p_business_id;
    if not found then raise exception 'NAO_ENCONTRADO' using errcode = 'P0001'; end if;
    v_keep_extras := v_existing.extras is not null and v_existing.service_id = p_service_id;
  end if;

  v_duration := case when v_keep_extras then v_existing.duration_minutes else v_service.duration_minutes end;
  v_name := case when v_keep_extras then v_existing.service_name else v_service.name end;

  perform pg_advisory_xact_lock(hashtextextended('agenda:' || v_prof::text, 0));

  select bs.fixed_slot_minutes into v_fixed from public.booking_settings bs where bs.business_id = p_business_id;
  v_prep := case when v_fixed is null then v_service.prep_minutes else 0 end;
  v_buffer := case when v_fixed is null then v_service.buffer_after_minutes else 0 end;
  v_end := p_starts_at + make_interval(mins => public.booking_block_minutes_multi(p_business_id, v_duration,
    1 + case when v_keep_extras then public.extras_service_count(v_existing.extras) else 0 end));

  if p_status not in ('cancelled', 'no_show') then
    v_problem := public.check_slot(p_business_id, v_prof, p_starts_at, v_end,
                                   v_prep, v_buffer,
                                   p_appointment_id, not coalesce(p_allow_outside_hours, false));
    if v_problem is not null then
      raise exception '%', v_problem using errcode = 'P0001';
    end if;
  end if;

  begin
    if p_appointment_id is null then
      insert into public.appointments (
        business_id, professional_id, service_id, client_id, starts_at, ends_at,
        prep_minutes, buffer_after_minutes, status, source, reference_code,
        service_name, price_cents, duration_minutes, notes, created_by, confirmed_at
      ) values (
        p_business_id, v_prof, v_service.id, p_client_id, p_starts_at, v_end,
        v_prep, v_buffer, p_status, 'admin', public.new_reference_code(),
        v_service.name, coalesce(p_price_cents, v_service.price_cents), v_service.duration_minutes,
        nullif(p_notes, ''), auth.uid(), case when p_status = 'confirmed' then now() end
      ) returning id into v_id;
    else
      update public.appointments a set
        professional_id = v_prof,
        service_id = v_service.id,
        client_id = p_client_id,
        starts_at = p_starts_at,
        ends_at = v_end,
        prep_minutes = v_prep,
        buffer_after_minutes = v_buffer,
        service_name = v_name,
        duration_minutes = v_duration,
        extras = case when v_keep_extras then a.extras else null end,
        price_cents = coalesce(p_price_cents, a.price_cents),
        status = p_status,
        notes = nullif(p_notes, ''),
        reschedule_count = a.reschedule_count + case when a.starts_at <> p_starts_at then 1 else 0 end,
        confirmed_at = case when p_status = 'confirmed' and a.confirmed_at is null then now() else a.confirmed_at end
      where a.id = p_appointment_id
      returning id into v_id;
    end if;
  exception when exclusion_violation then
    raise exception 'CONFLITO' using errcode = 'P0001';
  end;

  return v_id;
end;
$$;
revoke all on function public.extras_service_count(jsonb) from public, anon;
grant execute on function public.extras_service_count(jsonb) to authenticated, service_role;
revoke all on function public.booking_block_minutes_multi(uuid, integer, integer) from public, anon;
grant execute on function public.booking_block_minutes_multi(uuid, integer, integer) to authenticated, service_role;
revoke all on function public.get_available_slots_v3(uuid, uuid[], date, integer, uuid, boolean) from public, anon;
grant execute on function public.get_available_slots_v3(uuid, uuid[], date, integer, uuid, boolean) to authenticated, service_role;
revoke all on function public.get_available_days_v3(uuid, uuid[], date, date, integer, uuid) from public, anon;
grant execute on function public.get_available_days_v3(uuid, uuid[], date, date, integer, uuid) to authenticated, service_role;
revoke all on function public.coupon_check_multi(uuid, text, uuid[], text, boolean) from public, anon, authenticated;
grant execute on function public.coupon_check_multi(uuid, text, uuid[], text, boolean) to service_role;
revoke all on function public.referral_preview_multi(uuid, uuid[], text, text, text) from public, anon, authenticated;
grant execute on function public.referral_preview_multi(uuid, uuid[], text, text, text) to service_role;
revoke all on function public.create_online_booking_v5(uuid, uuid[], timestamptz, text, text, text, boolean, text, text, text, uuid[], text) from public, anon, authenticated;
grant execute on function public.create_online_booking_v5(uuid, uuid[], timestamptz, text, text, text, boolean, text, text, text, uuid[], text) to service_role;
