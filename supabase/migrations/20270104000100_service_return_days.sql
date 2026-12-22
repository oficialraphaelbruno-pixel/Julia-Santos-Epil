-- Prazo do convite de retorno por procedimento (vazio = padrão do Follow-up).
alter table public.services add column if not exists return_days integer check (return_days between 1 and 365);
