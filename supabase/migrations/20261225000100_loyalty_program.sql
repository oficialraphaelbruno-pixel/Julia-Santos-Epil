-- =====================================================================
-- Programa de fidelidade (cartão de carimbos)
-- * Cada atendimento CONCLUÍDO a partir da data de início vale 1 carimbo
--   (vários procedimentos no mesmo agendamento = 1 carimbo).
-- * A cada N carimbos (padrão 5) a cliente ganha 1 presente: o serviço escolhido
--   no painel (ex.: Virilha Completa), válido por X dias (padrão 180).
-- * O presente é usado num agendamento que tenha esse serviço (avulso ou dentro
--   de um combo): desconta o valor do serviço. Não junta com cupom; junta com indicação.
-- * O atendimento em que o presente é usado não conta carimbo (o cartão recomeça).
-- * Cancelar/faltar no agendamento que usou o presente devolve o presente.
-- * Ajustes manuais de carimbo ficam registrados com o motivo.
-- =====================================================================

create table public.loyalty_programs (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  enabled boolean not null default false,
  start_date date not null default current_date,
  visits_required integer not null default 5 check (visits_required between 2 and 20),
  reward_service_id uuid references public.services (id) on delete set null,
  reward_valid_days integer default 180 check (reward_valid_days is null or reward_valid_days between 7 and 730),
  -- Atendimento confirmado que já passou (dia encerrado) vira "Concluído" sozinho.
  auto_complete boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.loyalty_programs (business_id) select id from public.businesses on conflict do nothing;
create trigger loyalty_programs_updated_at before update on public.loyalty_programs
  for each row execute function public.set_updated_at();
create trigger audit_loyalty_programs after insert or update or delete on public.loyalty_programs
  for each row execute function public.audit_row_change();
create trigger area_fidelidade before insert or update or delete on public.loyalty_programs
  for each row execute function public.guard_area('fidelidade');

alter table public.loyalty_programs enable row level security;
revoke all on public.loyalty_programs from anon;
create policy "membros leem programa de fidelidade" on public.loyalty_programs
  for select to authenticated using (public.is_member(business_id));
create policy "proprietaria altera programa de fidelidade" on public.loyalty_programs
  for update to authenticated using (public.is_owner(business_id)) with check (public.is_owner(business_id));

create or replace function public.handle_new_business_loyalty()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.loyalty_programs (business_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
create trigger businesses_loyalty_program after insert on public.businesses
  for each row execute function public.handle_new_business_loyalty();

-- Presentes ganhos (um por cartão completo)
create table public.loyalty_rewards (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  client_id uuid not null,
  cycle integer not null check (cycle >= 1),
  status text not null default 'available' check (status in ('available', 'used', 'cancelled')),
  earned_at timestamptz not null default now(),
  expires_at timestamptz,
  used_appointment_id uuid references public.appointments (id) on delete set null,
  used_at timestamptz,
  discount_cents integer not null default 0 check (discount_cents >= 0),
  notified_at timestamptz,
  unique (client_id, cycle),
  foreign key (business_id, client_id) references public.clients (business_id, id) on delete cascade
);
create index loyalty_rewards_business_idx on public.loyalty_rewards (business_id, status);

-- Ajustes manuais de carimbos (com motivo)
create table public.loyalty_adjustments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  client_id uuid not null,
  delta integer not null check (delta between -20 and 20 and delta <> 0),
  reason text not null check (length(trim(reason)) between 3 and 200),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (business_id, client_id) references public.clients (business_id, id) on delete cascade
);
create index loyalty_adjustments_client_idx on public.loyalty_adjustments (client_id);

alter table public.appointments
  add column loyalty_reward_id uuid references public.loyalty_rewards (id) on delete set null,
  add column loyalty_discount_cents integer not null default 0 check (loyalty_discount_cents >= 0);

alter table public.loyalty_rewards enable row level security;
alter table public.loyalty_adjustments enable row level security;
revoke all on public.loyalty_rewards, public.loyalty_adjustments from anon;
grant select on public.loyalty_rewards, public.loyalty_adjustments to authenticated;
create policy "membros leem presentes de fidelidade" on public.loyalty_rewards
  for select to authenticated using (public.is_member(business_id));
create policy "membros leem ajustes de fidelidade" on public.loyalty_adjustments
  for select to authenticated using (public.is_member(business_id));
create trigger audit_loyalty_rewards after insert or update or delete on public.loyalty_rewards
  for each row execute function public.audit_row_change();
create trigger audit_loyalty_adjustments after insert or update or delete on public.loyalty_adjustments
  for each row execute function public.audit_row_change();

-- ---------------------------------------------------------------------
-- Carimbos da cliente: atendimentos concluídos desde a data de início
-- (exceto os que usaram presente) + ajustes manuais.
-- ---------------------------------------------------------------------
create or replace function public.loyalty_stamps(p_client_id uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select greatest(0,
    coalesce((
      select count(*)::int from public.appointments a
        join public.loyalty_programs p on p.business_id = a.business_id
        join public.businesses b on b.id = a.business_id
       where a.client_id = p_client_id and a.status = 'completed' and a.loyalty_reward_id is null
         and (a.starts_at at time zone b.timezone)::date >= p.start_date
    ), 0)
    + coalesce((select sum(j.delta)::int from public.loyalty_adjustments j where j.client_id = p_client_id), 0));
$$;

-- Cria os presentes que faltam (ou retira presente ainda não usado se um carimbo saiu).
create or replace function public.loyalty_sync(p_client_id uuid)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_business uuid; v_prog public.loyalty_programs%rowtype;
  v_earned integer; v_have integer; v_new integer := 0; v_cycle integer;
begin
  select c.business_id into v_business from public.clients c where c.id = p_client_id;
  if v_business is null then return 0; end if;
  select * into v_prog from public.loyalty_programs p where p.business_id = v_business;
  if not found or not v_prog.enabled then return 0; end if;
  perform pg_advisory_xact_lock(hashtextextended('fidelidade:' || p_client_id::text, 0));
  v_earned := public.loyalty_stamps(p_client_id) / v_prog.visits_required;
  select count(*) into v_have from public.loyalty_rewards r where r.client_id = p_client_id;
  while v_have < v_earned loop
    select coalesce(max(r.cycle), 0) + 1 into v_cycle from public.loyalty_rewards r where r.client_id = p_client_id;
    insert into public.loyalty_rewards (business_id, client_id, cycle, expires_at)
    values (v_business, p_client_id, v_cycle,
            case when v_prog.reward_valid_days is not null then now() + make_interval(days => v_prog.reward_valid_days) end);
    v_have := v_have + 1; v_new := v_new + 1;
  end loop;
  -- Carimbo retirado (ex.: concluído por engano): some o presente ainda não usado.
  while v_have > v_earned loop
    delete from public.loyalty_rewards r
     where r.id = (select x.id from public.loyalty_rewards x
                    where x.client_id = p_client_id and x.status = 'available'
                    order by x.cycle desc limit 1);
    if not found then exit; end if;
    v_have := v_have - 1;
  end loop;
  return v_new;
end;
$$;

-- Situação do cartão (usada no site, na Mel e no painel).
create or replace function public.loyalty_status(p_client_id uuid)
returns table (
  enabled boolean, visits_required integer, stamps_total integer, card_stamps integer,
  rewards_available integer, next_reward_id uuid, next_reward_expires_at timestamptz,
  rewards_used integer, reward_service_id uuid, reward_service_name text, reward_value_cents integer,
  start_date date
)
language plpgsql volatile security definer set search_path = '' as $$
declare v_business uuid; v_prog public.loyalty_programs%rowtype; v_stamps integer; v_svc public.services%rowtype;
begin
  select c.business_id into v_business from public.clients c where c.id = p_client_id;
  if v_business is null then return; end if;
  if coalesce(auth.role(), '') = 'authenticated' and not public.is_member(v_business) then return; end if;
  select * into v_prog from public.loyalty_programs p where p.business_id = v_business;
  if not found then return; end if;
  perform public.loyalty_sync(p_client_id);
  v_stamps := public.loyalty_stamps(p_client_id);
  select * into v_svc from public.services s where s.id = v_prog.reward_service_id;
  return query
  select v_prog.enabled, v_prog.visits_required, v_stamps,
         -- presente ganho e ainda não usado: o cartão aparece completo
         case when v_stamps > 0 and v_stamps % v_prog.visits_required = 0
                   and exists (select 1 from public.loyalty_rewards r where r.client_id = p_client_id and r.status = 'available'
                                  and (r.expires_at is null or r.expires_at > now()))
              then v_prog.visits_required else v_stamps % v_prog.visits_required end,
         (select count(*)::int from public.loyalty_rewards r where r.client_id = p_client_id and r.status = 'available'
             and (r.expires_at is null or r.expires_at > now())),
         (select r.id from public.loyalty_rewards r where r.client_id = p_client_id and r.status = 'available'
             and (r.expires_at is null or r.expires_at > now()) order by r.cycle limit 1),
         (select r.expires_at from public.loyalty_rewards r where r.client_id = p_client_id and r.status = 'available'
             and (r.expires_at is null or r.expires_at > now()) order by r.cycle limit 1),
         (select count(*)::int from public.loyalty_rewards r where r.client_id = p_client_id and r.status = 'used'),
         v_svc.id, v_svc.name, v_svc.price_cents, v_prog.start_date;
end;
$$;

-- O agendamento tem o serviço do presente (avulso, como adicional ou dentro de um combo)?
create or replace function public.loyalty_appointment_has_reward(p_appointment_id uuid, p_reward_service uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  with ids as (
    select a.service_id as sid from public.appointments a where a.id = p_appointment_id
    union
    select (e ->> 'service_id')::uuid from public.appointments a, jsonb_array_elements(coalesce(a.extras, '[]'::jsonb)) e
     where a.id = p_appointment_id and (e ->> 'service_id') is not null
  )
  select p_reward_service is not null and exists (
    select 1 from ids where ids.sid = p_reward_service
    union all
    select 1 from ids join public.service_combo_items ci on ci.combo_id = ids.sid where ci.service_id = p_reward_service
  );
$$;

-- Recalcula o sinal pendente depois de mudar o valor do agendamento.
create or replace function public.loyalty_refresh_deposit(p_appointment_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_a public.appointments%rowtype; v_s public.booking_settings%rowtype;
begin
  select * into v_a from public.appointments a where a.id = p_appointment_id;
  if not found or v_a.deposit_status <> 'aguardando' then return; end if;
  select * into v_s from public.booking_settings s where s.business_id = v_a.business_id;
  if v_a.price_cents <= 0 then
    update public.appointments set deposit_cents = 0, deposit_status = 'nao_exigido', deposit_due_at = null, deposit_full = false,
           status = case when v_a.source = 'online' and not coalesce(v_s.auto_confirm, false) then 'pending'::public.appointment_status else 'confirmed'::public.appointment_status end,
           confirmed_at = case when v_a.source = 'online' and not coalesce(v_s.auto_confirm, false) then null else now() end
     where id = p_appointment_id;
  else
    update public.appointments
       set deposit_cents = case when v_a.deposit_full then v_a.price_cents
                                else round(v_a.price_cents * coalesce(v_s.deposit_percent, 50) / 100.0)::int end
     where id = p_appointment_id;
  end if;
end;
$$;

-- Usa o presente de fidelidade num agendamento. Devolve o desconto (0 = não aplicou).
-- Online: chamado pelo servidor logo após criar o agendamento. Painel: botão "Usar presente".
create or replace function public.loyalty_apply(p_appointment_id uuid)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_a public.appointments%rowtype; v_prog public.loyalty_programs%rowtype;
  v_reward public.loyalty_rewards%rowtype; v_svc public.services%rowtype; v_disc integer;
begin
  select * into v_a from public.appointments a where a.id = p_appointment_id for update;
  if not found then raise exception 'NAO_ENCONTRADO' using errcode = 'P0001'; end if;
  if coalesce(auth.role(), '') = 'authenticated' and not public.is_member(v_a.business_id) then
    raise exception 'NAO_ENCONTRADO' using errcode = 'P0001';
  end if;
  if v_a.loyalty_reward_id is not null then return v_a.loyalty_discount_cents; end if;
  if v_a.status not in ('pending', 'confirmed', 'in_progress') then raise exception 'FIDELIDADE_STATUS' using errcode = 'P0001'; end if;
  if v_a.coupon_id is not null then raise exception 'FIDELIDADE_COM_CUPOM' using errcode = 'P0001'; end if;
  select * into v_prog from public.loyalty_programs p where p.business_id = v_a.business_id;
  if not found or not v_prog.enabled or v_prog.reward_service_id is null then return 0; end if;
  if not public.loyalty_appointment_has_reward(p_appointment_id, v_prog.reward_service_id) then
    raise exception 'FIDELIDADE_SEM_SERVICO' using errcode = 'P0001';
  end if;
  perform public.loyalty_sync(v_a.client_id);
  select * into v_reward from public.loyalty_rewards r
   where r.client_id = v_a.client_id and r.status = 'available' and (r.expires_at is null or r.expires_at > now())
   order by r.cycle limit 1 for update;
  if not found then raise exception 'FIDELIDADE_SEM_PRESENTE' using errcode = 'P0001'; end if;
  select * into v_svc from public.services s where s.id = v_prog.reward_service_id;
  v_disc := least(coalesce(v_svc.price_cents, 0), greatest(v_a.price_cents, 0));
  update public.appointments
     set price_cents = v_a.price_cents - v_disc,
         original_price_cents = coalesce(v_a.original_price_cents, v_a.price_cents),
         loyalty_reward_id = v_reward.id,
         loyalty_discount_cents = v_disc
   where id = p_appointment_id;
  update public.loyalty_rewards set status = 'used', used_appointment_id = p_appointment_id, used_at = now(), discount_cents = v_disc
   where id = v_reward.id;
  perform public.loyalty_refresh_deposit(p_appointment_id);
  return v_disc;
end;
$$;

-- Painel: desfaz o uso do presente (o presente volta para a cliente).
create or replace function public.loyalty_unapply(p_appointment_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_a public.appointments%rowtype;
begin
  select * into v_a from public.appointments a where a.id = p_appointment_id for update;
  if not found or not public.is_member(v_a.business_id) then raise exception 'NAO_ENCONTRADO' using errcode = 'P0001'; end if;
  if v_a.loyalty_reward_id is null then return; end if;
  update public.loyalty_rewards set status = 'available', used_appointment_id = null, used_at = null, discount_cents = 0
   where id = v_a.loyalty_reward_id and used_appointment_id = p_appointment_id;
  update public.appointments
     set price_cents = v_a.price_cents + v_a.loyalty_discount_cents, loyalty_reward_id = null, loyalty_discount_cents = 0
   where id = p_appointment_id;
  perform public.loyalty_refresh_deposit(p_appointment_id);
end;
$$;

-- Ajuste manual de carimbos (painel).
create or replace function public.loyalty_adjust(p_client_id uuid, p_delta integer, p_reason text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_business uuid;
begin
  select c.business_id into v_business from public.clients c where c.id = p_client_id;
  if v_business is null or not public.can_edit(v_business, 'fidelidade') then raise exception 'NAO_ENCONTRADO' using errcode = 'P0001'; end if;
  insert into public.loyalty_adjustments (business_id, client_id, delta, reason) values (v_business, p_client_id, p_delta, trim(p_reason));
  perform public.loyalty_sync(p_client_id);
end;
$$;

-- Eventos do agendamento: concluir dá carimbo; desfazer retira; cancelar devolve o presente.
create or replace function public.appointments_loyalty_events()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.status = 'completed') is distinct from (old.status = 'completed') then
    perform public.loyalty_sync(new.client_id);
  end if;
  if new.status in ('cancelled', 'no_show') and old.status not in ('cancelled', 'no_show') and new.loyalty_reward_id is not null then
    update public.loyalty_rewards set status = 'available', used_appointment_id = null, used_at = null, discount_cents = 0
     where id = new.loyalty_reward_id and used_appointment_id = new.id;
  end if;
  return new;
end;
$$;
create trigger appointments_loyalty after update of status on public.appointments
  for each row execute function public.appointments_loyalty_events();

-- Atendimentos confirmados de dias que já terminaram (até 3 dias atrás) viram "Concluído" (quando ligado).
create or replace function public.auto_complete_past_appointments(p_business_id uuid default null)
returns table (appointment_id uuid)
language sql volatile security definer set search_path = '' as $$
  update public.appointments a
     set status = 'completed', completed_at = now()
    from public.loyalty_programs p, public.businesses b
   where p.business_id = a.business_id and b.id = a.business_id and p.auto_complete
     and a.status in ('confirmed', 'in_progress')
     and (a.ends_at at time zone b.timezone)::date < (now() at time zone b.timezone)::date
     -- só os últimos 3 dias e a partir do início do programa: nada antigo é mexido (nem gera e-mail)
     and (a.ends_at at time zone b.timezone)::date >= greatest(p.start_date, (now() at time zone b.timezone)::date - 3)
     and (p_business_id is null or a.business_id = p_business_id)
  returning a.id;
$$;

-- Painel: lista de clientes no programa.
create or replace function public.loyalty_overview(p_business_id uuid)
returns table (
  client_id uuid, full_name text, phone text, email text,
  stamps_total integer, card_stamps integer, rewards_available integer, next_reward_expires_at timestamptz,
  rewards_used integer, last_visit timestamptz
)
language plpgsql volatile security definer set search_path = '' as $$
declare v_prog public.loyalty_programs%rowtype; r record;
begin
  if not public.is_member(p_business_id) then raise exception 'NAO_ENCONTRADO' using errcode = 'P0001'; end if;
  select * into v_prog from public.loyalty_programs p where p.business_id = p_business_id;
  for r in
    select distinct c.id from public.clients c
     where c.business_id = p_business_id and (
       exists (select 1 from public.appointments a join public.businesses b on b.id = a.business_id
                where a.client_id = c.id and a.status = 'completed'
                  and (a.starts_at at time zone b.timezone)::date >= v_prog.start_date)
       or exists (select 1 from public.loyalty_adjustments j where j.client_id = c.id)
       or exists (select 1 from public.loyalty_rewards w where w.client_id = c.id))
  loop
    return query
    select c.id, c.full_name, c.phone, c.email, s.stamps_total, s.card_stamps, s.rewards_available, s.next_reward_expires_at,
           s.rewards_used,
           (select max(a.starts_at) from public.appointments a where a.client_id = c.id and a.status = 'completed')
      from public.clients c, public.loyalty_status(r.id) s
     where c.id = r.id;
  end loop;
end;
$$;

revoke execute on function public.loyalty_stamps(uuid), public.loyalty_sync(uuid), public.loyalty_status(uuid),
  public.loyalty_appointment_has_reward(uuid, uuid), public.loyalty_refresh_deposit(uuid), public.loyalty_apply(uuid),
  public.loyalty_unapply(uuid), public.loyalty_adjust(uuid, integer, text), public.appointments_loyalty_events(),
  public.auto_complete_past_appointments(uuid), public.loyalty_overview(uuid), public.handle_new_business_loyalty()
  from public, anon, authenticated;
grant execute on function public.loyalty_status(uuid), public.loyalty_apply(uuid), public.loyalty_unapply(uuid),
  public.loyalty_adjust(uuid, integer, text), public.loyalty_overview(uuid) to authenticated;
grant execute on function public.loyalty_stamps(uuid), public.loyalty_sync(uuid), public.loyalty_status(uuid),
  public.loyalty_appointment_has_reward(uuid, uuid), public.loyalty_refresh_deposit(uuid), public.loyalty_apply(uuid),
  public.auto_complete_past_appointments(uuid), public.loyalty_overview(uuid) to service_role;
