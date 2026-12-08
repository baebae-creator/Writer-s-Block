-- 글로 AGI 개편 + 이어쓰기 푸시
--
-- 1) 편지 전용 흐름: 받는 사람·말투·둘만의 실제 재료를 책에 붙여 둔다.
-- 2) 소설 설정 시트: 세계관·인물·떡밥을 책에 붙여 두고 매 장 프롬프트에 넣는다.
-- 3) 진행률: '20장 중 N장'의 목표 장수를 책이 기억한다(푸시 마일스톤에도 쓴다).
-- 4) 푸시: 기기 토큰·알림 설정·발송 큐.
-- 모두 기존 데이터를 건드리지 않는 추가(alter add column / create table)다.

-- 1~3) 책에 붙는 새 정보 ------------------------------------------------
alter table public.books add column if not exists letter_profile jsonb;
alter table public.books add column if not exists novel_sheet jsonb;
alter table public.books add column if not exists goal_chapters int;

-- 0016이 books의 UPDATE를 열 단위로 제한한다. 새 열도 저자가 직접 고칠 수 있게 열어 준다.
grant update (letter_profile, novel_sheet, goal_chapters) on public.books to authenticated;

comment on column public.books.letter_profile is '편지: 받는 사람·호칭·말투·둘만 아는 재료';
comment on column public.books.novel_sheet is '소설: 세계관·등장인물·떡밥/플롯';
comment on column public.books.goal_chapters is '목표 장수(N/20장 진행률)';

-- 4) 푸시 ---------------------------------------------------------------
create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token text not null unique,
  platform text not null default 'android' check (platform in ('android', 'ios', 'web')),
  enabled boolean not null default true,
  hour int not null default 20 check (hour between 0 and 23),
  chapter boolean not null default true,
  milestone boolean not null default true,
  weekly boolean not null default true,
  last_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_idx on public.push_tokens(user_id);

-- 발송 큐: 보낼 것과 보낸 것을 같은 표에 남긴다(중복 방지 키 포함).
create table if not exists public.notification_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  book_id uuid references public.books(id) on delete set null,
  kind text not null check (kind in ('chapter', 'milestone', 'weekly', 'test')),
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  dedupe_key text unique,
  run_at timestamptz not null default now(),
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists notification_queue_due_idx on public.notification_queue(run_at) where sent_at is null;

alter table public.push_tokens enable row level security;
alter table public.notification_queue enable row level security;

drop policy if exists "push_tokens: 본인만" on public.push_tokens;
create policy "push_tokens: 본인만" on public.push_tokens for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 알림 큐는 서버(서비스 키)만 읽고 쓴다. 앱에는 권한을 주지 않는다.
revoke all on public.notification_queue from anon, authenticated;
grant select, insert, update, delete on public.push_tokens to authenticated;
-- 발송 함수는 서비스 키로 토큰·큐·책·장을 읽고 쓴다(새 표는 기본 권한이 자동으로 붙지 않는다).
grant all on public.push_tokens to service_role;
grant all on public.notification_queue to service_role;
grant select on public.books, public.chapters, public.interview_answers, public.app_settings to service_role;

drop trigger if exists push_tokens_touch on public.push_tokens;
create trigger push_tokens_touch before update on public.push_tokens
  for each row execute function public.touch_updated_at();

-- 운영 스위치(코드 배포 없이 끄고 켠다)
insert into public.app_settings (key, value) values
  ('push_enabled', 'true'),
  ('push_daily_cap', '2')
on conflict (key) do nothing;
