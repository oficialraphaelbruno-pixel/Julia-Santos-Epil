-- =====================================================================
-- Sorteios do studio (painel administrativo).
-- * giveaways: dados do sorteio (título, prêmio, regulamento, arte, data).
-- * giveaway_participants: lista de participantes (colada pelo painel ou
--   importada das clientes atendidas). Congelada depois do primeiro sorteio.
-- * giveaway_results: ganhadoras sorteadas. Só a função draw_giveaway grava
--   (ninguém escolhe a ganhadora "na mão"); cada resultado guarda quantas
--   pessoas participavam e um código de conferência da lista (SHA-256).
-- O sorteio usa gen_random_uuid() (gerador criptográfico do Postgres).
-- Área de permissão: "sorteios".
-- =====================================================================

create table public.giveaways (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  title text not null check (length(trim(title)) between 3 and 120),
  prize text not null default '' check (length(prize) <= 300),
  how_to_join text not null default '' check (length(how_to_join) <= 1500),
  rules text not null default '' check (length(rules) <= 8000),
  art_url text check (art_url is null or (art_url ~ '^https?://' and length(art_url) <= 500)),
  draw_at timestamptz,
  winners_count integer not null default 1 check (winners_count between 1 and 20),
  promo_text text not null default '' check (length(promo_text) <= 3000),
  result_text text not null default '' check (length(result_text) <= 3000),
  drawn_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create index giveaways_business_idx on public.giveaways (business_id, created_at desc);
create trigger giveaways_updated_at before update on public.giveaways
  for each row execute function public.set_updated_at();
alter table public.giveaways enable row level security;
revoke all on public.giveaways from anon;
create policy "membros veem sorteios" on public.giveaways
  for select to authenticated using (public.is_member(business_id));
create policy "proprietaria cria sorteios" on public.giveaways
  for insert to authenticated with check (public.can_edit(business_id, 'sorteios'));
create policy "proprietaria altera sorteios" on public.giveaways
  for update to authenticated using (public.can_edit(business_id, 'sorteios')) with check (public.can_edit(business_id, 'sorteios'));
create policy "proprietaria remove sorteios" on public.giveaways
  for delete to authenticated using (public.can_edit(business_id, 'sorteios'));

create table public.giveaway_participants (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  giveaway_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 120),
  contact text not null default '' check (length(contact) <= 120),
  client_id uuid references public.clients (id) on delete set null,
  dedupe_key text not null check (length(dedupe_key) between 1 and 250),
  created_at timestamptz not null default now(),
  foreign key (business_id, giveaway_id) references public.giveaways (business_id, id) on delete cascade,
  unique (giveaway_id, dedupe_key)
);
create index giveaway_participants_giveaway_idx on public.giveaway_participants (giveaway_id);
alter table public.giveaway_participants enable row level security;
revoke all on public.giveaway_participants from anon;

create table public.giveaway_results (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  giveaway_id uuid not null,
  participant_id uuid not null references public.giveaway_participants (id) on delete cascade,
  position integer not null check (position between 1 and 200),
  status text not null default 'valida' check (status in ('valida', 'desclassificada')),
  disqualify_reason text check (disqualify_reason is null or length(disqualify_reason) <= 200),
  participants_count integer not null,
  list_hash text not null,
  drawn_by uuid references auth.users (id) on delete set null,
  drawn_at timestamptz not null default now(),
  foreign key (business_id, giveaway_id) references public.giveaways (business_id, id) on delete cascade,
  unique (giveaway_id, participant_id),
  unique (giveaway_id, position)
);
alter table public.giveaway_results enable row level security;
revoke all on public.giveaway_results from anon;
create policy "membros veem resultados" on public.giveaway_results
  for select to authenticated using (public.is_member(business_id));
-- Sem políticas de insert/update/delete: só as funções abaixo mexem nos resultados.

-- Depois do primeiro sorteio a lista fica travada (ninguém entra nem sai).
create or replace function public.giveaway_is_open(p_giveaway_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.giveaway_results r where r.giveaway_id = p_giveaway_id);
$$;
revoke execute on function public.giveaway_is_open(uuid) from public, anon;
grant execute on function public.giveaway_is_open(uuid) to authenticated, service_role;

create policy "membros veem participantes" on public.giveaway_participants
  for select to authenticated using (public.is_member(business_id));
create policy "proprietaria adiciona participantes" on public.giveaway_participants
  for insert to authenticated with check (public.can_edit(business_id, 'sorteios') and public.giveaway_is_open(giveaway_id));
create policy "proprietaria remove participantes" on public.giveaway_participants
  for delete to authenticated using (public.can_edit(business_id, 'sorteios') and public.giveaway_is_open(giveaway_id));

-- Código de conferência: SHA-256 da lista ordenada (nome|contato), em hexadecimal.
create or replace function public.giveaway_list_hash(p_giveaway_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(string_agg(p.dedupe_key, E'\n' order by p.dedupe_key), ''), 'UTF8')), 'hex')
    from public.giveaway_participants p where p.giveaway_id = p_giveaway_id;
$$;
revoke execute on function public.giveaway_list_hash(uuid) from public, anon;
grant execute on function public.giveaway_list_hash(uuid) to authenticated, service_role;

-- Sorteia p_count ganhadoras entre quem ainda não foi sorteada.
create or replace function public.draw_giveaway(p_giveaway_id uuid, p_count integer default 1)
returns table (result_id uuid, participant_id uuid, name text, contact text, "position" integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_total integer;
  v_hash text;
  v_next integer;
  v_pick record;
begin
  select g.business_id into v_business from public.giveaways g where g.id = p_giveaway_id for update;
  if v_business is null then raise exception 'SORTEIO_NAO_ENCONTRADO'; end if;
  if not public.can_edit(v_business, 'sorteios') then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_count is null or p_count < 1 or p_count > 20 then raise exception 'QUANTIDADE_INVALIDA'; end if;

  select count(*) into v_total from public.giveaway_participants p where p.giveaway_id = p_giveaway_id;
  if v_total = 0 then raise exception 'SEM_PARTICIPANTES'; end if;
  if v_total - (select count(*) from public.giveaway_results r where r.giveaway_id = p_giveaway_id) < p_count then
    raise exception 'PARTICIPANTES_INSUFICIENTES';
  end if;
  v_hash := public.giveaway_list_hash(p_giveaway_id);
  select coalesce(max(r.position), 0) into v_next from public.giveaway_results r where r.giveaway_id = p_giveaway_id;

  for v_pick in
    select p.id, p.name, p.contact from public.giveaway_participants p
     where p.giveaway_id = p_giveaway_id
       and not exists (select 1 from public.giveaway_results r where r.giveaway_id = p_giveaway_id and r.participant_id = p.id)
     order by gen_random_uuid()
     limit p_count
  loop
    v_next := v_next + 1;
    insert into public.giveaway_results (business_id, giveaway_id, participant_id, position, participants_count, list_hash, drawn_by)
    values (v_business, p_giveaway_id, v_pick.id, v_next, v_total, v_hash, (select auth.uid()))
    returning id into result_id;
    participant_id := v_pick.id; name := v_pick.name; contact := v_pick.contact; "position" := v_next;
    return next;
  end loop;
  update public.giveaways set drawn_at = coalesce(drawn_at, now()) where id = p_giveaway_id;
end;
$$;
revoke execute on function public.draw_giveaway(uuid, integer) from public, anon;
grant execute on function public.draw_giveaway(uuid, integer) to authenticated;

-- Desclassifica uma ganhadora (ex.: não respondeu no prazo). A próxima é sorteada à parte.
create or replace function public.disqualify_giveaway_result(p_result_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_business uuid;
begin
  select r.business_id into v_business from public.giveaway_results r where r.id = p_result_id;
  if v_business is null then raise exception 'RESULTADO_NAO_ENCONTRADO'; end if;
  if not public.can_edit(v_business, 'sorteios') then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  update public.giveaway_results set status = 'desclassificada', disqualify_reason = nullif(left(trim(coalesce(p_reason, '')), 200), '')
   where id = p_result_id;
end;
$$;
revoke execute on function public.disqualify_giveaway_result(uuid, text) from public, anon;
grant execute on function public.disqualify_giveaway_result(uuid, text) to authenticated;
