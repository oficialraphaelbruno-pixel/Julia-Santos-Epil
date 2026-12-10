-- =====================================================================
-- Agenda de hora em hora, ocupando só o tempo real dos procedimentos.
-- booking_settings.occupy_round_minutes:
--   null -> cada agendamento ocupa o horário fixo inteiro (comportamento anterior);
--   30   -> ocupa a duração real arredondada para meia hora (ex.: 1h25 -> 1h30;
--           Buço 25 min -> 30 min). Logo que um atendimento termina, esse momento
--           também aparece como horário livre (ex.: 13h às 14h30 -> 14h30 livre),
--           além das horas cheias da grade.
-- =====================================================================
alter table public.booking_settings
  add column if not exists occupy_round_minutes integer
  check (occupy_round_minutes is null or occupy_round_minutes in (15, 30));

create or replace function public.booking_block_minutes(p_business_id uuid, p_natural_minutes integer)
returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select case
        when bs.fixed_slot_minutes is null then null
        when bs.occupy_round_minutes is not null
          then greatest(bs.occupy_round_minutes, (ceil(p_natural_minutes::numeric / bs.occupy_round_minutes) * bs.occupy_round_minutes)::int)
        else bs.fixed_slot_minutes end
       from public.booking_settings bs where bs.business_id = p_business_id),
    p_natural_minutes);
$$;

create or replace function public.booking_block_minutes_multi(p_business_id uuid, p_natural_minutes integer, p_count integer)
returns integer
language sql stable security definer set search_path = '' as $$
  select case
    when coalesce(p_count, 1) <= 1
      or exists (select 1 from public.booking_settings bs where bs.business_id = p_business_id and bs.occupy_round_minutes is not null)
      then public.booking_block_minutes(p_business_id, p_natural_minutes)
    else coalesce(
      (select greatest(bs.fixed_slot_minutes, (ceil(p_natural_minutes::numeric / bs.fixed_slot_minutes) * bs.fixed_slot_minutes)::int)
         from public.booking_settings bs where bs.business_id = p_business_id and bs.fixed_slot_minutes is not null),
      p_natural_minutes)
  end;
$$;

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

  -- Horários oferecidos: a grade (ex.: de hora em hora) e, quando o agendamento ocupa
  -- só o tempo real, também o momento em que cada atendimento/bloqueio termina.
  for v_cursor in
    select distinct t from (
      select generate_series(v_cursor, v_day_end, v_step) as t
      union
      select a.ends_at from public.appointments a
       where v_settings.occupy_round_minutes is not null
         and a.professional_id = v_prof and a.status not in ('cancelled', 'no_show')
         and (p_exclude_appointment_id is null or a.id <> p_exclude_appointment_id)
         and a.ends_at > v_cursor and a.ends_at < v_day_end
      union
      select tb.ends_at from public.time_blocks tb
       where v_settings.occupy_round_minutes is not null
         and tb.business_id = p_business_id and (tb.professional_id is null or tb.professional_id = v_prof)
         and tb.ends_at > v_cursor and tb.ends_at < v_day_end
    ) x order by t
  loop
    if v_cursor + v_dur <= v_day_end and v_cursor >= v_min_start and public.check_slot(
         p_business_id, v_prof, v_cursor, v_cursor + v_dur,
         case when v_settings.fixed_slot_minutes is null then v_prep else 0 end,
         case when v_settings.fixed_slot_minutes is null then v_buffer else 0 end,
         p_exclude_appointment_id, true) is null then
      slot_start := v_cursor;
      slot_end := v_cursor + v_dur;
      return next;
    end if;
  end loop;
end;
$$;

-- Recalcula o fim dos agendamentos futuros de quem usa o tempo real (só encurta,
-- nunca aumenta, para não criar conflito com quem já marcou).
create or replace function public.apply_occupy_round(p_business_id uuid)
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare v_n integer;
begin
  if coalesce(auth.role(), '') = 'authenticated' and not public.is_owner(p_business_id) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  update public.appointments a
     set ends_at = a.starts_at + make_interval(mins => public.booking_block_minutes_multi(a.business_id, a.duration_minutes, 1 + public.extras_service_count(a.extras)))
   where a.business_id = p_business_id
     and a.starts_at > now()
     and a.status not in ('cancelled', 'no_show')
     and a.duration_minutes > 0
     and a.starts_at + make_interval(mins => public.booking_block_minutes_multi(a.business_id, a.duration_minutes, 1 + public.extras_service_count(a.extras))) < a.ends_at;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.apply_occupy_round(uuid) from public, anon;
grant execute on function public.apply_occupy_round(uuid) to authenticated, service_role;
