-- Cupons de 2027 e regras do BEMVINDA10. Não duplica: cupom que já existe não é recriado.
-- :business = id do studio
insert into public.coupons (business_id, code, description, discount_type, discount_value, combo_discount_value,
  bonus_condition, bonus_discount_value, once_per_client, valid_from, valid_until, service_ids, is_public, active)
select b.id, v.code, v.descr, 'percent', v.pct, v.combo, v.cond, v.bonus, true, v.de::date, v.ate::date,
       case when v.code = 'PELE' then (select array_agg(s.id) from public.services s where s.business_id = b.id and s.name ilike 'Limpeza de Pele%') end,
       true, true
  from public.businesses b
 cross join (values
   ('CARNAVAL', 'Carnaval 2027', 10, null::int, 'combo_mais_avulso', 15::int, '2027-01-26', '2027-02-09'),
   ('MULHER', 'Mês das Mulheres 2027', 10, 15, null, null, '2027-03-01', '2027-03-31'),
   ('MAE', 'Dia das Mães 2027', 10, 15, null, null, '2027-05-01', '2027-05-31'),
   ('AMOR', 'Dia dos Namorados 2027', 10, 15, null, null, '2027-06-01', '2027-06-12'),
   ('PELE', 'Limpeza de Pele 2027', 10, null, null, null, '2027-08-02', '2027-08-31'),
   ('CLIENTE', 'Dia do Cliente 2027', 10, 15, null, null, '2027-09-13', '2027-09-18'),
   ('ROSA', 'Outubro Rosa 2027', 10, 15, null, null, '2027-10-01', '2027-10-31'),
   ('BLACK', 'Black Friday 2027', 15, 20, null, null, '2027-11-22', '2027-11-28'),
   ('NATAL', 'Natal 2027', 10, 15, null, null, '2027-12-03', '2027-12-24')
 ) as v(code, descr, pct, combo, cond, bonus, de, ate)
 where not exists (select 1 from public.coupons c where c.business_id = b.id and c.code = v.code)
   and (v.code <> 'PELE' or exists (select 1 from public.services s where s.business_id = b.id and s.name ilike 'Limpeza de Pele%'));

update public.coupons set discount_value = 10, combo_discount_value = 15, first_booking_only = true, once_per_client = true,
       is_public = true, valid_until = null, description = coalesce(description, 'Boas-vindas: só no primeiro agendamento')
 where code = 'BEMVINDA10';
