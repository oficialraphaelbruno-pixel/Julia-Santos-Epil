-- =====================================================================
-- Notificações do painel administrativo.
-- * admin_notifications: avisos de eventos feitos pelas clientes (novo
--   agendamento, remarcação, cancelamento, sinal informado, pedido de contato).
--   Gravados só pelo servidor; membros do studio leem.
-- * admin_notification_state: até quando cada usuária já viu os avisos (badge).
-- * push_subscriptions: aparelhos que aceitaram receber notificações do
--   navegador (Web Push), por usuária, com os tipos de aviso escolhidos.
-- * app_secrets: chaves do servidor (ex.: par VAPID do Web Push). Sem acesso
--   pelo navegador (RLS sem políticas).
-- * appointments.deposit_informed_at: a cliente avisou que já fez o Pix do sinal.
-- =====================================================================

alter table public.appointments add column deposit_informed_at timestamptz;

create table public.admin_notifications (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind text not null check (kind in ('booking', 'reschedule', 'cancel', 'deposit_informed', 'lead', 'test')),
  title text not null check (length(title) <= 120),
  body text not null check (length(body) <= 300),
  url text check (url is null or (url ~ '^/admin' and length(url) <= 200)),
  created_at timestamptz not null default now()
);
create index admin_notifications_business_idx on public.admin_notifications (business_id, created_at desc);
alter table public.admin_notifications enable row level security;
revoke all on public.admin_notifications from anon;
create policy "membros leem avisos do painel" on public.admin_notifications
  for select to authenticated using (public.is_member(business_id));

create table public.admin_notification_state (
  user_id uuid not null references auth.users (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  primary key (user_id, business_id)
);
alter table public.admin_notification_state enable row level security;
revoke all on public.admin_notification_state from anon;
create policy "usuaria le o proprio estado de avisos" on public.admin_notification_state
  for select to authenticated using (user_id = (select auth.uid()));
create policy "usuaria cria o proprio estado de avisos" on public.admin_notification_state
  for insert to authenticated with check (user_id = (select auth.uid()) and public.is_member(business_id));
create policy "usuaria atualiza o proprio estado de avisos" on public.admin_notification_state
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.is_member(business_id));

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh text not null check (length(p256dh) between 40 and 200),
  auth text not null check (length(auth) between 10 and 100),
  kinds text[] not null default array['booking', 'reschedule', 'cancel', 'deposit_informed', 'lead'],
  user_agent text check (user_agent is null or length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  failed_count integer not null default 0
);
create index push_subscriptions_business_idx on public.push_subscriptions (business_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon;
create policy "usuaria le os proprios aparelhos" on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy "usuaria cadastra o proprio aparelho" on public.push_subscriptions
  for insert to authenticated with check (user_id = (select auth.uid()) and public.is_member(business_id));
create policy "usuaria altera o proprio aparelho" on public.push_subscriptions
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.is_member(business_id));
create policy "usuaria remove o proprio aparelho" on public.push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));

create table public.app_secrets (
  key text primary key check (key ~ '^[a-z0-9_]{3,40}$'),
  value text not null,
  created_at timestamptz not null default now()
);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;
