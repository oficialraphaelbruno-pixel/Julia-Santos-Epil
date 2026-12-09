-- =====================================================================
-- Cupom no agendamento manual pelo painel.
-- admin_save_appointment_v2 = admin_save_appointment + cupom, na mesma transação:
--   * cupom igual ao que o agendamento já tinha -> nada muda no cupom;
--   * cupom novo -> validado com as mesmas regras do site (coupon_check:
--     ativo, validade, procedimento, valor mínimo, limite de usos, uma vez
--     por cliente) e o desconto é aplicado sobre o valor informado;
--   * cupom vazio -> remove o cupom do agendamento.
-- Se o cupom for recusado, nada é salvo (nem o agendamento).
-- =====================================================================
create or replace function public.admin_save_appointment_v2(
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
  p_coupon_code text default null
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

  v_id := public.admin_save_appointment(p_business_id, p_appointment_id, p_service_id, p_client_id,
                                        p_professional_id, p_starts_at, p_status, p_price_cents,
                                        p_notes, p_allow_outside_hours);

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

  select c.phone into v_phone from public.clients c where c.id = v_a.client_id;
  select * into v_chk from public.coupon_check(p_business_id, v_code, v_a.service_id, v_phone, true);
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

revoke all on function public.admin_save_appointment_v2(uuid, uuid, uuid, uuid, uuid, timestamptz, public.appointment_status, integer, text, boolean, text) from public, anon;
grant execute on function public.admin_save_appointment_v2(uuid, uuid, uuid, uuid, uuid, timestamptz, public.appointment_status, integer, text, boolean, text) to authenticated;
