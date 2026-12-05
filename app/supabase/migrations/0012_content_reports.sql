-- 신고(구글 플레이 사용자 제작 콘텐츠 정책): 공개된 책·리뷰를 신고할 수 있다. 처리는 운영자가 대시보드에서 한다.
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  book_id uuid references public.books(id) on delete cascade,
  review_id uuid references public.reviews(id) on delete cascade,
  reason text not null check (reason in ('spam', 'hate', 'sexual', 'violence', 'copyright', 'privacy', 'other')),
  detail text not null default '' check (char_length(detail) <= 500),
  status text not null default 'open' check (status in ('open', 'reviewed', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  check (book_id is not null or review_id is not null)
);
create index reports_status_idx on public.reports (status, created_at desc);
create index reports_book_idx on public.reports (book_id);
create index reports_review_idx on public.reports (review_id);
create index reports_reporter_idx on public.reports (reporter_id);
alter table public.reports enable row level security;
create policy "reports: 본인이 신고" on public.reports for insert to authenticated
  with check (reporter_id = (select auth.uid()));
create policy "reports: 본인 신고 보기" on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()));
grant select, insert on public.reports to authenticated;
