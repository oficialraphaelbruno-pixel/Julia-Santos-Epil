-- Abertura e clique nos e-mails de campanha e de retorno (medição própria).
alter table public.message_logs
  add column if not exists track_id uuid,
  add column if not exists opened_at timestamptz,
  add column if not exists clicked_at timestamptz;
create unique index if not exists message_logs_track_idx on public.message_logs (track_id) where track_id is not null;
