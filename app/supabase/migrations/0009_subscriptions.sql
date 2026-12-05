-- 읽기 구독(월 3,000원 / 연 30,000원). 결제는 앱스토어·구글플레이(RevenueCat 경유).
-- 구독 상태는 서버(RevenueCat 웹훅 → Edge Function)만 쓴다. 앱은 읽기만 한다.
create table public.subscriptions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  product_id text,
  store text,
  expires_at timestamptz,
  will_renew boolean not null default true,
  last_event_type text,
  last_event_ms bigint not null default 0,
  environment text,
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
create policy "subscriptions: 본인만 읽기" on public.subscriptions for select to authenticated
  using (user_id = (select auth.uid()));

-- 같은 웹훅이 두 번 와도 한 번만 처리하기 위한 기록
create table private.revenuecat_events (
  id text primary key,
  type text not null,
  app_user_id text,
  received_at timestamptz not null default now(),
  payload jsonb not null
);

-- 지금 읽기 구독이 살아 있는가
create or replace function private.has_active_subscription() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.subscriptions s
                 where s.user_id = (select auth.uid()) and s.expires_at > now());
$$;
grant execute on function private.has_active_subscription() to authenticated;
revoke execute on function private.has_active_subscription() from public, anon;

-- 장 읽기 권한: 저자 / 공개된 책의 1장은 누구나(무료 미리보기) / 전체 공개 책의 나머지 장은 구독자만
drop policy "chapters: 저자 또는 공개 범위 안에서 읽기" on public.chapters;
create policy "chapters: 저자·미리보기·구독자 읽기" on public.chapters for select
  using (
    private.is_book_owner(book_id)
    or exists (
      select 1 from public.books b
      where b.id = book_id and b.status = 'published'
        and (
          (b.visibility in ('public', 'first_chapter') and no = 1)
          or (b.visibility = 'public' and private.has_active_subscription())
        )
    )
  );

-- 차례(장 번호·제목·글자 수)는 구독 전에도 보이도록 books.toc에 따로 둔다(본문은 RLS로 보호).
alter table public.books add column toc jsonb not null default '[]'::jsonb;

create or replace function private.refresh_toc() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  bid uuid := coalesce(new.book_id, old.book_id);
begin
  update public.books b set toc = coalesce((
    select jsonb_agg(jsonb_build_object('no', c.no, 'title', c.title,
                     'chars', length(regexp_replace(c.content, '\s', '', 'g'))) order by c.no)
    from public.chapters c where c.book_id = bid and length(trim(c.content)) > 0), '[]'::jsonb)
  where b.id = bid;
  return null;
end; $$;
revoke execute on function private.refresh_toc() from public, anon, authenticated;
create trigger chapters_refresh_toc after insert or update of no, title, content or delete on public.chapters
  for each row execute function private.refresh_toc();

-- 이미 있는 책의 차례 채우기
update public.books b set toc = coalesce((
  select jsonb_agg(jsonb_build_object('no', c.no, 'title', c.title,
                   'chars', length(regexp_replace(c.content, '\s', '', 'g'))) order by c.no)
  from public.chapters c where c.book_id = b.id and length(trim(c.content)) > 0), '[]'::jsonb);

-- 웹훅 기록은 API로 접근해야 하므로 public에 두되, 정책 없이 RLS로 잠근다(서버 키만 접근)
alter table private.revenuecat_events set schema public;
alter table public.revenuecat_events enable row level security;
revoke all on public.revenuecat_events from anon, authenticated;
