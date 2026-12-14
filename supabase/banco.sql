create table if not exists public.metas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  nome text not null,
  emoji text default '🎯',
  alvo numeric not null check (alvo > 0),
  prazo date,
  created_at timestamptz not null default now()
);

create table if not exists public.aportes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  meta_id uuid not null references public.metas on delete cascade,
  valor numeric not null check (valor > 0),
  data date not null default current_date
);

create table if not exists public.perfil (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  ganho numeric not null default 0,
  percentual int not null default 20
);

-- Cada pessoa só enxerga e altera os próprios dados
alter table public.metas enable row level security;
alter table public.aportes enable row level security;
alter table public.perfil enable row level security;

drop policy if exists "dono" on public.metas;
create policy "dono" on public.metas for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "dono" on public.aportes;
create policy "dono" on public.aportes for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (select 1 from public.metas m where m.id = meta_id and m.user_id = auth.uid()));
drop policy if exists "dono" on public.perfil;
create policy "dono" on public.perfil for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.metas, public.aportes, public.perfil to authenticated;

alter table public.perfil
  add column if not exists nome text,
  add column if not exists foto text,
  add column if not exists idioma text;

-- Sincronização em tempo real
do $$ declare t text; begin
  foreach t in array array['metas','aportes','perfil'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop;
end $$;
