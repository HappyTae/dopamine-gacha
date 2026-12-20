-- ============================================================
-- 🎰 dopamine-gacha · Supabase 서버 세이브 스냅샷 백업 (gacha_save_backups)
-- ------------------------------------------------------------
-- 사용법
--   1. Supabase 대시보드 → 왼쪽 메뉴 SQL Editor → New query
--   2. 이 파일 내용을 그대로 붙여 넣고 Run
--   · supabase-setup.sql(gacha_saves)을 이미 실행한 뒤, 이 파일만 따로 실행하면 됩니다.
--   · 한 번 실행하면 끝이고, 다시 실행해도 안전합니다 (if not exists · drop policy if exists).
--   · 이 표는 로그인한 본인(auth.uid() = user_id)만 읽고·추가하고·지울 수 있고,
--     로그인하지 않은 요청(anon)은 아무것도 볼 수 없습니다.
--   · 이 SQL을 실행하지 않아도 게임·로그인·기존 자동 저장(gacha_saves)은 그대로 작동합니다.
-- ============================================================

create table if not exists public.gacha_save_backups (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  save_data jsonb not null,
  reason text not null default 'auto',
  summary jsonb,
  created_at timestamptz not null default now()
);

create index if not exists gacha_save_backups_user_created_idx
  on public.gacha_save_backups (user_id, created_at desc);

alter table public.gacha_save_backups enable row level security;

grant select, insert, delete on table public.gacha_save_backups to authenticated;
grant usage, select on sequence public.gacha_save_backups_id_seq to authenticated;

-- 1) 본인 백업 읽기
drop policy if exists "gacha_save_backups_select_own" on public.gacha_save_backups;
create policy "gacha_save_backups_select_own"
  on public.gacha_save_backups
  for select
  to authenticated
  using (auth.uid() = user_id);

-- 2) 본인 백업 추가
drop policy if exists "gacha_save_backups_insert_own" on public.gacha_save_backups;
create policy "gacha_save_backups_insert_own"
  on public.gacha_save_backups
  for insert
  to authenticated
  with check (auth.uid() = user_id);

-- 3) 본인 백업 지우기 (최근 5개만 유지할 때 오래된 것 정리)
drop policy if exists "gacha_save_backups_delete_own" on public.gacha_save_backups;
create policy "gacha_save_backups_delete_own"
  on public.gacha_save_backups
  for delete
  to authenticated
  using (auth.uid() = user_id);
