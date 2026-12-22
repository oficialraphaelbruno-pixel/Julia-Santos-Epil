-- Tema "Mês das Mulheres" no vale-presente.
alter table public.gift_card_campaigns drop constraint gift_card_campaigns_theme_check;
alter table public.gift_card_campaigns add constraint gift_card_campaigns_theme_check
  check (theme in ('geral', 'natal', 'maes', 'namorados', 'aniversario', 'mulheres'));
alter table public.gift_cards drop constraint gift_cards_theme_check;
alter table public.gift_cards add constraint gift_cards_theme_check
  check (theme in ('geral', 'natal', 'maes', 'namorados', 'aniversario', 'mulheres'));
