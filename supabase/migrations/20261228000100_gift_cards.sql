-- =====================================================================
-- Vale-presente digital
-- * Configuração e campanhas (Natal, Dia das Mães...) — painel do administrador geral.
-- * Compra pelo site: cartão pela InfinitePay (confirmação automática) ou Pix na
--   chave do studio (a equipe confirma no painel).
-- * Vale de valor (saldo) ou de procedimento. Usado no agendamento (online ou no
--   painel): desconta do valor. Cancelar/faltar devolve o saldo.
-- * A venda entra no Financeiro (payments) no dia do pagamento.
-- =====================================================================
create table public.gift_card_settings (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  enabled boolean not null default false,
  amounts integer[] not null default '{5000,10000,15000}',
  service_ids uuid[] not null default '{}',
  valid_days integer not null default 365 check (valid_days between 30 and 730),
  updated_at timestamptz not null default now(),
  check (cardinality(amounts) <= 8)
);
insert into public.gift_card_settings (business_id) select id from public.businesses on conflict do nothing;

create table public.gift_card_campaigns (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 60),
  theme text not null default 'geral' check (theme in ('geral', 'natal', 'maes', 'namorados', 'aniversario')),
  headline text not null default '' check (length(headline) <= 120),
  default_message text not null default '' check (length(default_message) <= 400),
  starts_on date,
  ends_on date,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create table public.gift_cards (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  code text not null unique check (code ~ '^VP-[A-Z0-9]{4}-[A-Z0-9]{4}$'),
  campaign_id uuid references public.gift_card_campaigns (id) on delete set null,
  theme text not null default 'geral' check (theme in ('geral', 'natal', 'maes', 'namorados', 'aniversario')),
  kind text not null check (kind in ('valor', 'procedimento')),
  service_id uuid references public.services (id) on delete set null,
  service_name text,
  amount_cents integer not null check (amount_cents between 1000 and 500000),
  balance_cents integer not null check (balance_cents >= 0),
  buyer_name text not null check (length(trim(buyer_name)) between 2 and 120),
  buyer_email text not null check (buyer_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  buyer_phone text not null check (buyer_phone ~ '^[0-9]{10,15}$'),
  recipient_name text not null check (length(trim(recipient_name)) between 2 and 120),
  recipient_email text check (recipient_email is null or recipient_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  message text not null default '' check (length(message) <= 400),
  status text not null default 'aguardando' check (status in ('aguardando', 'ativo', 'usado', 'cancelado')),
  payment_method public.payment_method,
  paid_at timestamptz,
  expires_at timestamptz,
  transaction_nsu text,
  receipt_url text,
  pix_informed_at timestamptz,
  checkout_url text,
  email_sent_at timestamptz,
  created_at timestamptz not null default now(),
  check (balance_cents <= amount_cents)
);
create index gift_cards_business_idx on public.gift_cards (business_id, created_at desc);

create table public.gift_card_redemptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  gift_card_id uuid not null references public.gift_cards (id) on delete cascade,
  appointment_id uuid references public.appointments (id) on delete set null,
  amount_cents integer not null check (amount_cents > 0),
  reversed_at timestamptz,
  created_at timestamptz not null default now()
);
create index gift_card_redemptions_card_idx on public.gift_card_redemptions (gift_card_id);
create index gift_card_redemptions_appt_idx on public.gift_card_redemptions (appointment_id);

alter table public.appointments
  add column if not exists gift_card_discount_cents integer not null default 0 check (gift_card_discount_cents >= 0);

-- RLS: a equipe lê; configuração e campanhas só pelo administrador geral (via servidor).
alter table public.gift_card_settings enable row level security;
alter table public.gift_card_campaigns enable row level security;
alter table public.gift_cards enable row level security;
alter table public.gift_card_redemptions enable row level security;
revoke all on public.gift_card_settings, public.gift_card_campaigns, public.gift_cards, public.gift_card_redemptions from anon, authenticated;
grant select on public.gift_card_settings, public.gift_card_campaigns, public.gift_cards, public.gift_card_redemptions to authenticated;
create policy "membros leem config do vale" on public.gift_card_settings for select to authenticated using (public.is_member(business_id));
create policy "membros leem campanhas do vale" on public.gift_card_campaigns for select to authenticated using (public.is_member(business_id));
create policy "membros leem vales" on public.gift_cards for select to authenticated using (public.is_member(business_id));
create policy "membros leem usos de vale" on public.gift_card_redemptions for select to authenticated using (public.is_member(business_id));
create trigger audit_gift_cards after insert or update or delete on public.gift_cards
  for each row execute function public.audit_row_change();
create trigger audit_gift_card_settings after insert or update or delete on public.gift_card_settings
  for each row execute function public.audit_row_change();

-- Pagamento confirmado: ativa o vale, define a validade e lança a receita no Financeiro.
create or replace function public.gift_card_mark_paid(
  p_gift_card_id uuid, p_method public.payment_method, p_transaction_nsu text default null, p_receipt_url text default null
) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare v_g public.gift_cards%rowtype; v_s public.gift_card_settings%rowtype;
begin
  select * into v_g from public.gift_cards g where g.id = p_gift_card_id for update;
  if not found then raise exception 'NAO_ENCONTRADO' using errcode = 'P0001'; end if;
  if coalesce(auth.role(), '') = 'authenticated' and not public.is_member(v_g.business_id) then
    raise exception 'NAO_ENCONTRADO' using errcode = 'P0001';
  end if;
  if v_g.status <> 'aguardando' then return false; end if;
  select * into v_s from public.gift_card_settings s where s.business_id = v_g.business_id;
  update public.gift_cards
     set status = 'ativo', paid_at = now(), payment_method = p_method,
         expires_at = now() + make_interval(days => coalesce(v_s.valid_days, 365)),
         transaction_nsu = left(p_transaction_nsu, 120), receipt_url = left(p_receipt_url, 500)
   where id = p_gift_card_id;
  insert into public.payments (business_id, appointment_id, client_id, kind, method, amount_cents, paid_at, notes, description)
  values (v_g.business_id, null, null, 'pagamento', p_method, v_g.amount_cents, now(),
          'Vale-presente ' || v_g.code,
          'Vale-presente ' || v_g.code || ' — ' || v_g.buyer_name || ' para ' || v_g.recipient_name);
  return true;
end;
$$;

-- Usa o vale num agendamento. Devolve o valor descontado.
create or replace function public.gift_card_apply(p_appointment_id uuid, p_code text)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare v_a public.appointments%rowtype; v_g public.gift_cards%rowtype; v_amt integer;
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
  if v_g.kind = 'procedimento' and v_g.service_id is not null
     and not public.loyalty_appointment_has_reward(p_appointment_id, v_g.service_id) then
    raise exception 'VALE_SEM_PROCEDIMENTO' using errcode = 'P0001';
  end if;
  v_amt := least(v_g.balance_cents, greatest(v_a.price_cents, 0));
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

-- Devolve o saldo dos vales usados num agendamento (cancelamento, falta ou "remover vale").
create or replace function public.gift_card_reverse(p_appointment_id uuid, p_restore_price boolean default false)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare r record; v_total integer := 0; v_business uuid;
begin
  select a.business_id into v_business from public.appointments a where a.id = p_appointment_id;
  if v_business is null then return 0; end if;
  if coalesce(auth.role(), '') = 'authenticated' and not public.is_member(v_business) then
    raise exception 'NAO_ENCONTRADO' using errcode = 'P0001';
  end if;
  for r in select * from public.gift_card_redemptions x where x.appointment_id = p_appointment_id and x.reversed_at is null for update loop
    update public.gift_card_redemptions set reversed_at = now() where id = r.id;
    update public.gift_cards
       set balance_cents = least(amount_cents, balance_cents + r.amount_cents),
           status = case when status = 'cancelado' then status else 'ativo' end
     where id = r.gift_card_id;
    v_total := v_total + r.amount_cents;
  end loop;
  if p_restore_price and v_total > 0 then
    update public.appointments
       set price_cents = price_cents + v_total, gift_card_discount_cents = greatest(0, gift_card_discount_cents - v_total)
     where id = p_appointment_id;
    perform public.loyalty_refresh_deposit(p_appointment_id);
  end if;
  return v_total;
end;
$$;

create or replace function public.appointments_gift_card_events()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('cancelled', 'no_show') and old.status not in ('cancelled', 'no_show') and new.gift_card_discount_cents > 0 then
    perform public.gift_card_reverse(new.id, false);
  end if;
  return new;
end;
$$;
create trigger appointments_gift_card after update of status on public.appointments
  for each row execute function public.appointments_gift_card_events();

revoke execute on function public.gift_card_mark_paid(uuid, public.payment_method, text, text), public.gift_card_apply(uuid, text),
  public.gift_card_reverse(uuid, boolean), public.appointments_gift_card_events() from public, anon, authenticated;
grant execute on function public.gift_card_mark_paid(uuid, public.payment_method, text, text), public.gift_card_apply(uuid, text),
  public.gift_card_reverse(uuid, boolean) to authenticated, service_role;
