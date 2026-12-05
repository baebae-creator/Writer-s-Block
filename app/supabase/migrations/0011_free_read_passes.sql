-- 무료 체험(수노처럼): 구독 없이도 최근 30일 동안 책 N권(기본 3권)을 끝까지 읽을 수 있다.
-- 한 번 연 책은 그 뒤 30일 동안 계속 읽을 수 있다. 권수는 app_settings에서 바꾼다.
create table public.app_settings (key text primary key, value jsonb not null);
alter table public.app_settings enable row level security;
create policy "settings: 누구나 읽기" on public.app_settings for select using (true);
grant select on public.app_settings to anon, authenticated;
insert into public.app_settings values ('free_books_per_30_days', '3');

create table public.read_passes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, book_id)
);
create index read_passes_user_idx on public.read_passes (user_id, created_at desc);
alter table public.read_passes enable row level security;

create or replace function private.free_passes_left() returns int
language sql stable security definer set search_path = '' as $$
  select greatest(0,
    coalesce((select (value #>> '{}')::int from public.app_settings where key = 'free_books_per_30_days'), 3)
    - (select count(*)::int from public.read_passes p
       where p.user_id = (select auth.uid()) and p.created_at > now() - interval '30 days'));
$$;

create or replace function private.has_read_pass(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.read_passes p
                 where p.user_id = (select auth.uid()) and p.book_id = b
                   and p.created_at > now() - interval '30 days');
$$;
grant execute on function private.free_passes_left(), private.has_read_pass(uuid) to authenticated;
revoke execute on function private.free_passes_left(), private.has_read_pass(uuid) from public, anon;

create policy "passes: 본인 것 읽기" on public.read_passes for select to authenticated
  using (user_id = (select auth.uid()));
create policy "passes: 체험권 쓰기" on public.read_passes for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.free_passes_left() > 0
    and exists (select 1 from public.books b where b.id = book_id and b.status = 'published'
                and b.visibility = 'public' and b.author_id <> (select auth.uid()))
  );
grant select, insert on public.read_passes to authenticated;

drop policy "chapters: 저자·미리보기·구독자 읽기" on public.chapters;
create policy "chapters: 저자·미리보기·구독자·체험권 읽기" on public.chapters for select
  using (
    private.is_book_owner(book_id)
    or exists (
      select 1 from public.books b
      where b.id = book_id and b.status = 'published'
        and (
          (b.visibility in ('public', 'first_chapter') and no = 1)
          or (b.visibility = 'public' and (private.has_active_subscription() or private.has_read_pass(b.id)))
        )
    )
  );

create or replace function public.reading_access() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'subscribed', private.has_active_subscription(),
    'expires_at', (select s.expires_at from public.subscriptions s where s.user_id = (select auth.uid())),
    'free_left', private.free_passes_left(),
    'free_total', coalesce((select (value #>> '{}')::int from public.app_settings where key = 'free_books_per_30_days'), 3),
    'pass_book_ids', coalesce((select jsonb_agg(p.book_id) from public.read_passes p
                               where p.user_id = (select auth.uid()) and p.created_at > now() - interval '30 days'), '[]'::jsonb));
$$;
revoke execute on function public.reading_access() from public, anon;
grant execute on function public.reading_access() to authenticated;
