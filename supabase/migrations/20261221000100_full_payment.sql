-- =====================================================================
-- Pagamento do procedimento completo no agendamento online.
-- booking_settings.allow_full_payment: a cliente pode escolher pagar o valor
-- completo (em vez de só o sinal). appointments.deposit_full marca quando o
-- "sinal" cobrado é o valor completo (mesmo fluxo: Pix/InfinitePay e confirmação).
-- =====================================================================
alter table public.booking_settings add column if not exists allow_full_payment boolean not null default false;
alter table public.appointments add column if not exists deposit_full boolean not null default false;

-- Registro no financeiro diz se foi o sinal ou o pagamento completo.
create or replace function public.infinitepay_mark_paid(
  p_link_id uuid,
  p_transaction_nsu text,
  p_slug text,
  p_capture_method text,
  p_paid_amount integer,
  p_installments integer,
  p_receipt_url text
) returns table (appointment_id uuid, newly_paid boolean, confirmed boolean, appointment_status public.appointment_status)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_link public.payment_links%rowtype;
  v_a public.appointments%rowtype;
  v_card boolean := coalesce(p_capture_method, '') <> 'pix';
  v_confirmed boolean := false;
begin
  select * into v_link from public.payment_links l where l.id = p_link_id for update;
  if not found then raise exception 'LINK_NAO_ENCONTRADO' using errcode = 'P0001'; end if;

  select * into v_a from public.appointments a where a.id = v_link.appointment_id for update;

  if v_link.status = 'pago' then
    return query select v_a.id, false, false, v_a.status;
    return;
  end if;

  update public.payment_links l
     set status = 'pago', transaction_nsu = p_transaction_nsu, slug = coalesce(p_slug, l.slug),
         capture_method = p_capture_method, paid_amount_cents = p_paid_amount,
         installments = p_installments, receipt_url = p_receipt_url, paid_at = now()
   where l.id = v_link.id;

  -- Taxa repassada à cliente: a dona recebe o sinal cheio, sem taxa a descontar.
  insert into public.payments (
    business_id, appointment_id, client_id, kind, method, amount_cents, notes,
    card_channel, installments, fee_rate, fee_cents
  ) values (
    v_link.business_id, v_a.id, v_a.client_id, 'pagamento',
    case when v_card then 'cartao_credito' else 'pix' end::public.payment_method,
    v_link.amount_cents,
    case when v_a.deposit_full then 'Pagamento completo pago pela InfinitePay (' else 'Sinal pago pela InfinitePay (' end || case when v_card then 'cartão' else 'Pix' end || ')',
    case when v_card then 'link' end,
    case when v_card then greatest(coalesce(p_installments, 1), 1) end,
    null,
    0
  );

  if v_a.deposit_status = 'aguardando' then
    update public.appointments a
       set deposit_status = 'pago', deposit_paid_at = now(),
           status = case when a.status = 'pending' then 'confirmed'::public.appointment_status else a.status end,
           confirmed_at = case when a.status = 'pending' then now() else a.confirmed_at end
     where a.id = v_a.id;
    v_confirmed := v_a.status = 'pending';
  end if;

  select * into v_a from public.appointments a where a.id = v_a.id;
  return query select v_a.id, true, v_confirmed, v_a.status;
end;
$$;
