-- =====================================================================
-- Sinal pela InfinitePay (Checkout Integrado): Pix ou cartão de crédito,
-- com confirmação automática do agendamento quando o pagamento é aprovado.
-- O link é criado pelo servidor (handle = InfiniteTag sem "$"; API Key opcional,
-- só em variável de ambiente). O aviso (webhook) não é assinado: o servidor
-- confere cada pagamento em /payment_check antes de chamar infinitepay_mark_paid.
-- =====================================================================
alter table public.booking_settings
  add column deposit_provider text not null default 'pix_manual'
    check (deposit_provider in ('pix_manual', 'infinitepay')),
  add column infinitepay_handle text
    check (infinitepay_handle is null or infinitepay_handle ~ '^[a-z0-9][a-z0-9_.-]{1,59}$');

create table public.payment_links (
  id uuid primary key default gen_random_uuid(),          -- também é o order_nsu enviado à InfinitePay
  business_id uuid not null references public.businesses (id) on delete cascade,
  appointment_id uuid not null references public.appointments (id) on delete cascade,
  provider text not null default 'infinitepay' check (provider in ('infinitepay')),
  purpose text not null default 'sinal' check (purpose in ('sinal')),
  amount_cents integer not null check (amount_cents >= 100),
  url text not null,
  status text not null default 'aberto' check (status in ('aberto', 'pago')),
  slug text,
  transaction_nsu text,
  capture_method text,
  paid_amount_cents integer,
  installments integer,
  receipt_url text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index payment_links_appointment_idx on public.payment_links (appointment_id, created_at desc);

alter table public.payment_links enable row level security;
revoke all on public.payment_links from anon, authenticated;
grant select on public.payment_links to authenticated;
-- leitura pela equipe; gravação só pelo servidor (chave secreta)
create policy "membros leem links de pagamento" on public.payment_links
  for select to authenticated using (public.is_member(business_id));

-- Pagamento aprovado e conferido: registra no Financeiro, marca o sinal como pago
-- e confirma o agendamento pendente. Idempotente (avisos repetidos não duplicam).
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
  v_rate numeric;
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

  -- Taxa só informativa: a dona absorve a taxa do crédito à vista no link
  -- (se a cliente parcelar, o acréscimo do parcelamento é pago por ela).
  if v_card then
    select r.rate into v_rate from public.card_fee_rates r
     where r.business_id = v_link.business_id and r.channel = 'link' and r.brand = 'todas'
       and r.method = 'credito' and r.installments = 1;
  end if;

  insert into public.payments (
    business_id, appointment_id, client_id, kind, method, amount_cents, notes,
    card_channel, installments, fee_rate, fee_cents
  ) values (
    v_link.business_id, v_a.id, v_a.client_id, 'pagamento',
    case when v_card then 'cartao_credito' else 'pix' end::public.payment_method,
    v_link.amount_cents,
    'Sinal pago pela InfinitePay (' || case when v_card then 'cartão' else 'Pix' end || ')',
    case when v_card then 'link' end,
    case when v_card then greatest(coalesce(p_installments, 1), 1) end,
    v_rate,
    case when v_card and v_rate is not null then round(v_link.amount_cents * v_rate / 100.0)::integer else 0 end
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
revoke all on function public.infinitepay_mark_paid(uuid, text, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.infinitepay_mark_paid(uuid, text, text, text, integer, integer, text) to service_role;
