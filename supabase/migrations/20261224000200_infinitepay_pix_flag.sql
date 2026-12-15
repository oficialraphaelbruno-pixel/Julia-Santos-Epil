-- Pix pela InfinitePay só funciona com uma chave Pix cadastrada na conta InfinitePay.
-- Enquanto não estiver ativo, o site mostra o Pix direto na chave do studio e
-- usa o link da InfinitePay só para cartão.
alter table public.booking_settings
  add column if not exists infinitepay_pix boolean not null default false;
