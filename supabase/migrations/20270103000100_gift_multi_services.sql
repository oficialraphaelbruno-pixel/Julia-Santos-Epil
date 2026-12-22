-- Vale-presente só de procedimentos, com um ou mais por vale.
alter table public.gift_cards add column if not exists service_ids uuid[] not null default '{}';
update public.gift_cards set service_ids = array[service_id] where service_id is not null and cardinality(service_ids) = 0;

-- Usa o vale num agendamento. Desconta no máximo o preço dos procedimentos presenteados
-- que estão nele; o que sobrar fica no vale para os outros.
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
