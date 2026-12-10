-- =====================================================================
-- Painel: editar os procedimentos de um agendamento (ex.: incluir Perna Completa
-- num agendamento de "Combo virilha completa + bumbum"). O painel envia a lista
-- completa de procedimentos adicionais; nome, duração e espaço na agenda são
-- recalculados e conferidos contra outros atendimentos. Itens que vieram de
-- oferta mantêm o preço de oferta.
-- =====================================================================
create or replace function public.admin_save_appointment_multi(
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
  p_extra_service_ids uuid[]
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
  v_ids uuid[];
  v_n integer;
  v_extras jsonb;
  v_extra_names text;
  v_extra_min integer := 0;
  v_found integer := 0;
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
  end if;

  -- Procedimentos adicionais escolhidos no painel (a lista completa substitui a anterior).
  select coalesce(array_agg(x order by o), '{}'::uuid[]) into v_ids
    from (select x, min(o) o from unnest(coalesce(p_extra_service_ids, '{}'::uuid[])) with ordinality t(x, o)
           where x <> p_service_id group by x) d;
  v_n := cardinality(v_ids);
  if v_n > 9 then raise exception 'SERVICO_INDISPONIVEL' using errcode = 'P0001'; end if;
  if v_n > 0 then
    -- Mantém o preço de oferta de itens que já estavam no agendamento.
    select count(*), coalesce(sum(s.duration_minutes), 0),
           string_agg(s.name, ' + ' order by array_position(v_ids, s.id)),
           jsonb_agg(coalesce(
             (select e from jsonb_array_elements(case when p_appointment_id is not null and jsonb_typeof(v_existing.extras) = 'array'
                                                      then v_existing.extras else '[]'::jsonb end) e
               where (e->>'service_id')::uuid = s.id limit 1),
             jsonb_build_object('kind', 'servico', 'service_id', s.id, 'name', s.name,
                                'price_cents', s.price_cents, 'original_price_cents', s.price_cents,
                                'duration_minutes', s.duration_minutes)) order by array_position(v_ids, s.id))
      into v_found, v_extra_min, v_extra_names, v_extras
      from public.services s
     where s.business_id = p_business_id and s.id = any (v_ids);
    if v_found <> v_n then raise exception 'SERVICO_INDISPONIVEL' using errcode = 'P0001'; end if;
  end if;
  v_keep_extras := v_n > 0;
  v_duration := v_service.duration_minutes + v_extra_min;
  v_name := case when v_n > 0 then v_service.name || ' + ' || v_extra_names else v_service.name end;

  perform pg_advisory_xact_lock(hashtextextended('agenda:' || v_prof::text, 0));

  select bs.fixed_slot_minutes into v_fixed from public.booking_settings bs where bs.business_id = p_business_id;
  v_prep := case when v_fixed is null then (select max(s.prep_minutes) from public.services s where s.id = any (v_ids || p_service_id)) else 0 end;
  v_buffer := case when v_fixed is null then (select max(s.buffer_after_minutes) from public.services s where s.id = any (v_ids || p_service_id)) else 0 end;
  v_end := p_starts_at + make_interval(mins => public.booking_block_minutes_multi(p_business_id, v_duration, 1 + v_n));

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
        service_name, price_cents, duration_minutes, notes, created_by, confirmed_at, extras
      ) values (
        p_business_id, v_prof, v_service.id, p_client_id, p_starts_at, v_end,
        v_prep, v_buffer, p_status, 'admin', public.new_reference_code(),
        v_name, coalesce(p_price_cents, v_service.price_cents + coalesce((select sum((e->>'price_cents')::int) from jsonb_array_elements(coalesce(v_extras, '[]'::jsonb)) e), 0)), v_duration,
        nullif(p_notes, ''), auth.uid(), case when p_status = 'confirmed' then now() end, v_extras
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
        extras = v_extras,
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
  select * into v_chk from public.coupon_check_multi(p_business_id, v_code,
    array[v_a.service_id] || coalesce((select array_agg((e->>'service_id')::uuid) from jsonb_array_elements(coalesce(v_a.extras, '[]'::jsonb)) e), '{}'::uuid[]),
    v_phone, true);
  if v_chk.error is not null then
    raise exception '%', v_chk.error using errcode = 'P0001';
  end if;

  select * into v_c from public.coupons c where c.id = v_chk.coupon_id;
  v_disc := case when v_c.discount_type = 'percent'
                 then round(v_a.price_cents * v_c.discount_value / 100.0)::integer
                 else v_c.discount_value end;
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

revoke all on function public.admin_save_appointment_multi(uuid, uuid, uuid, uuid, uuid, timestamptz, public.appointment_status, integer, text, boolean, uuid[]) from public, anon;
grant execute on function public.admin_save_appointment_multi(uuid, uuid, uuid, uuid, uuid, timestamptz, public.appointment_status, integer, text, boolean, uuid[]) to authenticated;
revoke all on function public.admin_save_appointment_v3(uuid, uuid, uuid, uuid, uuid, timestamptz, public.appointment_status, integer, text, boolean, text, uuid[]) from public, anon;
grant execute on function public.admin_save_appointment_v3(uuid, uuid, uuid, uuid, uuid, timestamptz, public.appointment_status, integer, text, boolean, text, uuid[]) to authenticated;
