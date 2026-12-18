-- =====================================================================
-- Restante dispensado (cortesia/acerto): registro só com desconto e valor
-- recebido zero — não entra no caixa, mas o atendimento fica quitado.
-- =====================================================================
alter table public.payments drop constraint if exists payments_amount_cents_check;
alter table public.payments add constraint payments_amount_cents_check
  check (amount_cents >= 0 and (amount_cents > 0 or discount_cents > 0));
