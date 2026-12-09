-- =====================================================================
-- Etiqueta "Parceiro VIP" na cliente (parceria / permuta). Coluna: clients.permuta.
-- No agendamento manual pelo painel, cliente permuta pode usar o mesmo cupom
-- quantas vezes for necessário (sem a regra "uma vez por cliente").
-- =====================================================================
alter table public.clients add column permuta boolean not null default false;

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

  -- Parceiro VIP (permuta): o cupom pode ser usado quantas vezes for preciso
  -- (não confere "uma vez por cliente"; as demais regras continuam valendo).
  select case when c.permuta then null else c.phone end into v_phone from public.clients c where c.id = v_a.client_id;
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

-- Visão da cliente com a etiqueta (coluna nova no fim; mesma segurança do invocador).
create or replace view public.client_overview with (security_invoker = true) as
SELECT id, business_id, full_name, phone, email, birthday, notes, privacy_accepted_at,
    marketing_consent, marketing_consent_at, source, created_at, updated_at, photo_path,
    blocked_at, blocked_reason,
    ( SELECT max(a.starts_at) FROM public.appointments a
       WHERE a.client_id = c.id AND a.status = 'completed'::public.appointment_status) AS last_visit,
    ( SELECT min(a.starts_at) FROM public.appointments a
       WHERE a.client_id = c.id AND (a.status = ANY (ARRAY['pending'::public.appointment_status, 'confirmed'::public.appointment_status])) AND a.starts_at > now()) AS next_appointment,
    (( SELECT count(*) FROM public.appointments a
       WHERE a.client_id = c.id AND a.status = 'completed'::public.appointment_status))::integer AS completed_count,
    (( SELECT COALESCE(sum(a.price_cents), 0::bigint) FROM public.appointments a
       WHERE a.client_id = c.id AND a.status = 'completed'::public.appointment_status))::integer AS total_spent_cents,
    permuta
   FROM public.clients c;
