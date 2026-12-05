-- 앱 안 의견 보내기(비공개 테스트·출시 후 문의). 운영자는 대시보드에서 확인한다.
create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('bug', 'idea', 'question', 'praise')),
  message text not null check (char_length(message) between 2 and 2000),
  screen text,
  app_version text,
  device text,
  status text not null default 'new' check (status in ('new', 'seen', 'done')),
  created_at timestamptz not null default now()
);
create index feedback_user_idx on public.feedback (user_id);
create index feedback_status_idx on public.feedback (status, created_at desc);
alter table public.feedback enable row level security;
create policy "feedback: 본인이 보내기" on public.feedback for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "feedback: 본인 것 보기" on public.feedback for select to authenticated
  using (user_id = (select auth.uid()));
grant select, insert on public.feedback to authenticated;
