-- =====================================================================
-- Agendamento fora do horário: feito à noite/madrugada (ex.: 21h–7h) para a
-- manhã seguinte (até 12h) fica "aguardando confirmação do studio", mesmo com
-- confirmação automática ligada ou sinal pago pela InfinitePay.
-- =====================================================================
alter table public.booking_settings
  add column if not exists night_confirm_enabled boolean not null default false,
  add column if not exists night_start time not null default '21:00',
  add column if not exists night_end time not null default '07:00',
  add column if not exists night_until time not null default '12:00';

alter table public.appointments
  add column if not exists needs_studio_confirmation boolean not null default false;

-- Sinal pago pela InfinitePay: não confirma sozinho quando o agendamento precisa da confirmação do studio.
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
    case when v_a.deposit_full then 'Pagamento completo pago pela InfinitePay (' else 'Sinal pago pela InfinitePay (' end || case when v_card then 'cartão' else 'Pix' end || ')'
      || case when v_a.deposit_status = 'pago' then ' — ATENÇÃO: o sinal já estava marcado como recebido no painel; confira se há registro em duplicidade' else '' end,
    case when v_card then 'link' end,
    case when v_card then greatest(coalesce(p_installments, 1), 1) end,
    null,
    0
  );

  if v_a.deposit_status = 'aguardando' then
    update public.appointments a
       set deposit_status = 'pago', deposit_paid_at = now(),
           status = case when a.status = 'pending' and not a.needs_studio_confirmation then 'confirmed'::public.appointment_status else a.status end,
           confirmed_at = case when a.status = 'pending' and not a.needs_studio_confirmation then now() else a.confirmed_at end
     where a.id = v_a.id;
    v_confirmed := v_a.status = 'pending' and not v_a.needs_studio_confirmation;
  end if;

  select * into v_a from public.appointments a where a.id = v_a.id;
  return query select v_a.id, true, v_confirmed, v_a.status;
end;
$$;
