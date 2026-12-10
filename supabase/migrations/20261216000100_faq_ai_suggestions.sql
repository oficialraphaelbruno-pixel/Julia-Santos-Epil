-- =====================================================================
-- FAQ automático: para cada pergunta que a assistente não soube responder,
-- a IA sugere uma resposta (com base só nos dados do studio) e um link de
-- apoio. A dona publica com um clique. As respostas do FAQ podem ter um link
-- de apoio (página real do site), mostrado na página Dúvidas e pela Mel.
-- =====================================================================
alter table public.faq_items
  add column link_key text check (link_key is null or link_key in (
    'descontos', 'novidades', 'pagamento', 'cuidados_pre', 'cuidados_pos',
    'agendar', 'consultar', 'termos', 'privacidade', 'instagram', 'whatsapp'));

-- suggestion = {status, categoria, pergunta, resposta, link, falta}
alter table public.assistant_logs
  add column suggestion jsonb,
  add column suggested_at timestamptz;

create policy "proprietaria atualiza perguntas da assistente" on public.assistant_logs
  for update to authenticated using (public.is_owner(business_id)) with check (public.is_owner(business_id));
grant update (suggestion, suggested_at) on public.assistant_logs to authenticated;
