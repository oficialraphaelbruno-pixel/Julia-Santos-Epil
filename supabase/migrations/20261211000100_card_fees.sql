-- =====================================================================
-- Taxas de cartão (InfinitePay): tabela de taxas por canal, bandeira e
-- parcelas, e taxa/valor líquido em cada pagamento com cartão.
--   canal 'link' = link de pagamento / checkout online (bandeira 'todas')
--   canal 'tap'  = InfiniteTap / maquininha (taxa por bandeira)
-- =====================================================================
create table public.card_fee_settings (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  provider text not null default 'InfinitePay',
  plan text not null default '1_dia_util'
    check (plan in ('na_hora', '1_dia_util', '14_dias', '30_dias', 'outro')),
  pass_to_client boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.card_fee_rates (
  business_id uuid not null references public.businesses (id) on delete cascade,
  channel text not null check (channel in ('link', 'tap')),
  brand text not null check (brand in ('todas', 'visa', 'mastercard', 'elo', 'amex', 'hipercard')),
  method text not null check (method in ('credito', 'debito')),
  installments integer not null check (installments between 1 and 12),
  rate numeric(5, 2) not null check (rate >= 0 and rate < 100),
  updated_at timestamptz not null default now(),
  primary key (business_id, channel, brand, method, installments),
  check (method = 'credito' or installments = 1),
  check ((channel = 'link') = (brand = 'todas'))
);

alter table public.card_fee_settings enable row level security;
alter table public.card_fee_rates enable row level security;
revoke all on public.card_fee_settings, public.card_fee_rates from anon;

create policy "membros leem config de taxas" on public.card_fee_settings
  for select to authenticated using (public.is_member(business_id));
create policy "financeiro grava config de taxas" on public.card_fee_settings
  for insert to authenticated with check (public.can_edit(business_id, 'financeiro'));
create policy "financeiro altera config de taxas" on public.card_fee_settings
  for update to authenticated using (public.can_edit(business_id, 'financeiro')) with check (public.can_edit(business_id, 'financeiro'));

create policy "membros leem taxas" on public.card_fee_rates
  for select to authenticated using (public.is_member(business_id));
create policy "financeiro grava taxas" on public.card_fee_rates
  for insert to authenticated with check (public.can_edit(business_id, 'financeiro'));
create policy "financeiro altera taxas" on public.card_fee_rates
  for update to authenticated using (public.can_edit(business_id, 'financeiro')) with check (public.can_edit(business_id, 'financeiro'));
create policy "financeiro remove taxas" on public.card_fee_rates
  for delete to authenticated using (public.can_edit(business_id, 'financeiro'));

-- Pagamento com cartão: canal, bandeira, parcelas e taxa descontada.
alter table public.payments
  add column fee_cents integer not null default 0 check (fee_cents >= 0),
  add column card_channel text check (card_channel in ('link', 'tap')),
  add column card_brand text check (card_brand in ('visa', 'mastercard', 'elo', 'amex', 'hipercard')),
  add column installments integer check (installments between 1 and 12),
  add column fee_rate numeric(5, 2);

-- Taxas informadas pela dona (InfinitePay, plano 1 dia útil, sem Nitro, sem repasse).
insert into public.card_fee_settings (business_id, plan, pass_to_client)
select b.id, '1_dia_util', false from public.businesses b where b.slug = 'julia-santos-epil'
on conflict (business_id) do nothing;

insert into public.card_fee_rates (business_id, channel, brand, method, installments, rate)
select b.id, r.channel, r.brand, 'credito', r.inst, r.rate
  from public.businesses b
 cross join (values
   ('link', 'todas', 1, 4.20), ('link', 'todas', 2, 6.09),
   ('tap', 'visa', 1, 3.15), ('tap', 'mastercard', 1, 3.15),
   ('tap', 'visa', 2, 5.39), ('tap', 'mastercard', 2, 5.39),
   ('tap', 'amex', 1, 4.91), ('tap', 'elo', 1, 4.91)
 ) as r(channel, brand, inst, rate)
 where b.slug = 'julia-santos-epil'
on conflict do nothing;
