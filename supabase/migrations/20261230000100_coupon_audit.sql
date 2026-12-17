-- =====================================================================
-- Histórico de alterações dos cupons (quem, quando, antes → depois).
-- Ex.: saber exatamente quando um cupom foi desativado ou teve a validade mudada.
-- =====================================================================
create or replace function public.audit_coupon_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_details jsonb; v_actor uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, jsonb_build_object('de', to_jsonb(old) -> n.key, 'para', n.value)) into v_details
      from jsonb_each(to_jsonb(new)) n
     where n.value is distinct from (to_jsonb(old) -> n.key) and n.key not in ('updated_at');
    if v_details is null then return new; end if;
  else
    v_details := to_jsonb(coalesce(new, old));
  end if;
  v_details := v_details || jsonb_build_object('codigo', coalesce(new.code, old.code));
  insert into public.audit_logs (business_id, actor_id, actor_label, action, entity, entity_id, details)
  values (coalesce(new.business_id, old.business_id), v_actor, case when v_actor is null then 'sistema' else null end,
          lower(tg_op), 'coupons', coalesce(new.id, old.id), v_details);
  return coalesce(new, old);
end;
$$;
revoke execute on function public.audit_coupon_change() from public, anon, authenticated;
drop trigger if exists audit_coupons on public.coupons;
create trigger audit_coupons after insert or update or delete on public.coupons
  for each row execute function public.audit_coupon_change();
