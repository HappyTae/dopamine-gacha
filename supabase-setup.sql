-- ============================================================
-- 🎰 dopamine-gacha · Supabase 클라우드 세이브 설정 (gacha_saves)
-- ------------------------------------------------------------
-- 사용법
--   1. Supabase 대시보드 → 왼쪽 메뉴 SQL Editor → New query
--   2. 이 파일 내용을 그대로 붙여 넣고 Run
--   · 한 번 실행하면 끝이고, 다시 실행해도 안전합니다 (drop policy if exists).
--   · 이 표는 로그인한 본인(auth.uid() = user_id)만 읽고 쓸 수 있고,
--     로그인하지 않은 요청(anon)은 아무것도 볼 수 없습니다.
-- ============================================================

create table if not exists public.gacha_saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  save_data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.gacha_saves enable row level security;

grant select, insert, update, delete on table public.gacha_saves to authenticated;

-- 1) 본인 세이브 읽기
drop policy if exists "gacha_saves_select_own" on public.gacha_saves;
create policy "gacha_saves_select_own"
  on public.gacha_saves
  for select
  to authenticated
  using (auth.uid() = user_id);

-- 2) 본인 세이브 처음 저장 (upsert 의 insert)
drop policy if exists "gacha_saves_insert_own" on public.gacha_saves;
create policy "gacha_saves_insert_own"
  on public.gacha_saves
  for insert
  to authenticated
  with check (auth.uid() = user_id);

-- 3) 본인 세이브 덮어쓰기 (upsert 의 update)
drop policy if exists "gacha_saves_update_own" on public.gacha_saves;
create policy "gacha_saves_update_own"
  on public.gacha_saves
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4) 본인 세이브 지우기
drop policy if exists "gacha_saves_delete_own" on public.gacha_saves;
create policy "gacha_saves_delete_own"
  on public.gacha_saves
  for delete
  to authenticated
  using (auth.uid() = user_id);
