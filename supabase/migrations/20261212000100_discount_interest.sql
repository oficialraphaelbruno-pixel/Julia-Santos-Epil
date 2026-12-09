-- =====================================================================
-- Etiqueta de interesse nas inscritas de e-mail (ex.: "desconto"), para a
-- dona filtrar e enviar campanhas depois. Só existe para quem deixou o
-- e-mail e aceitou receber novidades (LGPD).
-- =====================================================================
alter table public.newsletter_subscribers
  add column interests text[] not null default '{}'
    check (interests <@ array['desconto']::text[]);

create or replace function public.subscribe_newsletter_v2(p_business_id uuid, p_email text, p_source text default 'site', p_interest text default null)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_tags text[] := case when p_interest in ('desconto') then array[p_interest] else '{}'::text[] end;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'EMAIL_INVALIDO' using errcode = 'P0001';
  end if;
  if p_source not in ('site', 'faq', 'assistente', 'quiz', 'pos') then p_source := 'site'; end if;
  insert into public.newsletter_subscribers (business_id, email, source, interests)
  values (p_business_id, v_email, p_source, v_tags)
  on conflict (business_id, lower(email)) do update
     set unsubscribed_at = null,
         consent_at = case when public.newsletter_subscribers.unsubscribed_at is not null then now()
                           else public.newsletter_subscribers.consent_at end,
         interests = (select coalesce(array_agg(distinct t order by t), '{}')
                        from unnest(public.newsletter_subscribers.interests || excluded.interests) t);
  return true;
end;
$$;
revoke execute on function public.subscribe_newsletter_v2(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.subscribe_newsletter_v2(uuid, text, text, text) to service_role;
