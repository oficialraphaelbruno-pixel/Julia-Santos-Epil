-- =====================================================================
-- Sócios: pró-labore, compras e investimentos. SOMENTE o administrador geral.
-- (sem gatilho de auditoria: o registro de auditoria é visível à proprietária)
-- =====================================================================
create table public.partners (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (length(name) between 2 and 60),
  percent numeric(5,2) not null default 0 check (percent between 0 and 100),
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (business_id, id)
);

create table public.partner_settings (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  reserve_percent numeric(5,2) not null default 0 check (reserve_percent between 0 and 100),
  updated_at timestamptz not null default now()
);

create table public.partner_purchases (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  purchased_on date not null,
  description text not null check (length(description) between 2 and 160),
  category text not null default 'Outros' check (length(category) between 2 and 60),
  supplier text,
  kind text not null default 'despesa' check (kind in ('despesa', 'investimento')),
  amount_cents integer not null check (amount_cents > 0),
  paid_by uuid,                       -- null = pago pela empresa
  method text not null check (method in ('pix', 'dinheiro', 'cartao_credito', 'cartao_debito', 'boleto', 'transferencia')),
  account text,                       -- banco ou cartão (ex.: Banco do Brasil, Cartão PJ)
  installments int not null default 1 check (installments between 1 and 48),
  paid_installments int not null default 0 check (paid_installments >= 0),
  first_due date not null,
  in_result boolean not null default true,  -- falso: já está nas Despesas do Financeiro
  receipt_path text,
  notes text,
  created_at timestamptz not null default now(),
  check (paid_installments <= installments),
  foreign key (business_id, paid_by) references public.partners (business_id, id)
);
create index partner_purchases_idx on public.partner_purchases (business_id, purchased_on desc);

create table public.partner_reimbursements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  partner_id uuid not null,
  paid_on date not null,
  amount_cents integer not null check (amount_cents > 0),
  notes text,
  created_at timestamptz not null default now(),
  foreign key (business_id, partner_id) references public.partners (business_id, id)
);

create table public.partner_closings (
  business_id uuid not null references public.businesses (id) on delete cascade,
  month date not null,
  data jsonb not null,
  closed_at timestamptz not null default now(),
  primary key (business_id, month)
);

do $$
declare t text;
begin
  foreach t in array array['partners', 'partner_settings', 'partner_purchases', 'partner_reimbursements', 'partner_closings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create policy "so administrador geral" on public.%I for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin())', t);
  end loop;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('partner-docs', 'partner-docs', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;
create policy "administrador geral gerencia notas dos socios" on storage.objects
  for all to authenticated
  using (bucket_id = 'partner-docs' and public.is_platform_admin())
  with check (bucket_id = 'partner-docs' and public.is_platform_admin());

insert into public.partners (business_id, name, percent, position)
select b.id, n.name, n.percent, n.position from public.businesses b
cross join (values ('Julia', 60, 1), ('Raphael', 40, 2)) as n(name, percent, position);
