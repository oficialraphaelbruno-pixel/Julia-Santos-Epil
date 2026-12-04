-- =====================================================================
-- Mel profissional: ajuda no agendamento e follow-up.
-- * assistant_leads: pessoas que pediram, pela assistente, para o studio
--   chamar no WhatsApp (nome, WhatsApp, serviço de interesse). Quando a
--   pessoa agenda (mesmo WhatsApp), o pedido vira "agendou" sozinho.
-- * assistant_settings.followup_return_days: lembrete de retorno por e-mail
--   N dias depois do último atendimento (desligado quando nulo).
-- * Nova mensagem de boas-vindas padrão (tom acolhedor e profissional).
-- =====================================================================

create table public.assistant_leads (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  phone text not null check (phone ~ '^[0-9]{10,15}$'),
  service_name text check (service_name is null or length(service_name) <= 120),
  note text check (note is null or length(note) <= 500),
  status text not null default 'novo' check (status in ('novo', 'contatado', 'agendou', 'sem_interesse')),
  consent_at timestamptz not null default now(),
  contacted_at timestamptz,
  booked_appointment_id uuid references public.appointments (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index assistant_leads_business_idx on public.assistant_leads (business_id, status, created_at desc);
create index assistant_leads_phone_idx on public.assistant_leads (business_id, phone);
create trigger assistant_leads_updated_at before update on public.assistant_leads
  for each row execute function public.set_updated_at();
create trigger audit_assistant_leads after insert or update or delete on public.assistant_leads
  for each row execute function public.audit_row_change();

alter table public.assistant_leads enable row level security;
revoke all on public.assistant_leads from anon;
create policy "membros leem pedidos de contato" on public.assistant_leads
  for select to authenticated using (public.is_member(business_id));
create policy "proprietaria altera pedidos de contato" on public.assistant_leads
  for update to authenticated using (public.is_owner(business_id)) with check (public.is_owner(business_id));
create policy "proprietaria exclui pedidos de contato" on public.assistant_leads
  for delete to authenticated using (public.is_owner(business_id));

-- Pedido de contato feito pela assistente (só o servidor chama). Um pedido aberto por WhatsApp
-- nos últimos 7 dias é atualizado em vez de duplicado.
create or replace function public.create_assistant_lead(
  p_business_id uuid, p_name text, p_phone text, p_service text default null, p_note text default null
) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  select l.id into v_id from public.assistant_leads l
   where l.business_id = p_business_id and l.phone = p_phone and l.status in ('novo', 'contatado')
     and l.created_at > now() - interval '7 days'
   order by l.created_at desc limit 1;
  if v_id is not null then
    update public.assistant_leads
       set name = left(trim(p_name), 80),
           service_name = coalesce(nullif(left(trim(coalesce(p_service, '')), 120), ''), service_name),
           note = coalesce(nullif(left(trim(coalesce(p_note, '')), 500), ''), note),
           status = 'novo', consent_at = now()
     where id = v_id;
    return v_id;
  end if;
  insert into public.assistant_leads (business_id, name, phone, service_name, note)
  values (p_business_id, left(trim(p_name), 80), p_phone,
          nullif(left(trim(coalesce(p_service, '')), 120), ''), nullif(left(trim(coalesce(p_note, '')), 500), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.create_assistant_lead(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_assistant_lead(uuid, text, text, text, text) to service_role;

-- Quando a pessoa agenda com o mesmo WhatsApp, o pedido de contato vira "agendou".
create or replace function public.mark_assistant_lead_booked()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.assistant_leads l
     set status = 'agendou', booked_appointment_id = new.id
    from public.clients c
   where c.id = new.client_id and l.business_id = new.business_id and l.phone = c.phone
     and l.status in ('novo', 'contatado') and l.created_at > now() - interval '60 days';
  return new;
end;
$$;
create trigger appointments_mark_assistant_lead after insert on public.appointments
  for each row execute function public.mark_assistant_lead_booked();

-- Lembrete de retorno (desligado por padrão)
alter table public.assistant_settings
  add column followup_return_days integer check (followup_return_days is null or followup_return_days between 7 and 365);

-- Boas-vindas: tom acolhedor e profissional (troca só onde ainda está o texto padrão antigo)
alter table public.assistant_settings alter column welcome_message set default
  'Olá! Eu sou a Mel, assistente virtual do studio 🍯 Posso te ajudar a encontrar um horário, tirar dúvidas sobre os cuidados antes e depois da epilação, pagamento e agendamento.';
update public.assistant_settings
   set welcome_message = 'Olá! Eu sou a Mel, assistente virtual do studio 🍯 Posso te ajudar a encontrar um horário, tirar dúvidas sobre os cuidados antes e depois da epilação, pagamento e agendamento.'
 where welcome_message = 'Oi, flor! Eu sou a Mel 🍯 Estou aqui para te ajudar com dúvidas sobre os cuidados antes e depois da epilação, pagamento e agendamento. Como posso te ajudar hoje?';
