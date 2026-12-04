-- 경험서재 MVP 스키마
-- 원칙: 쓰는 중인 책·인터뷰·소재는 저자만, 공개된 책만 모두가 본다.

create extension if not exists pgcrypto;

-- 프로필 ------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null default '작가',
  bio text not null default '',
  avatar_url text,
  created_at timestamptz not null default now()
);

-- 책 ----------------------------------------------------------------------
create table public.books (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  subtitle text not null default '',
  genre text not null default 'essay',
  one_liner text not null default '',
  logline text not null default '',
  status text not null default 'writing' check (status in ('writing', 'done', 'published')),
  visibility text not null default 'private' check (visibility in ('public', 'first_chapter', 'private')),
  assist_level text not null default 'coach' check (assist_level in ('coach', 'continue', 'polish', 'draft')),
  voice_profile jsonb,
  cover_style text not null default 'minimal',
  cover_url text,
  pdf_url text,
  author_share numeric not null default 1,
  view_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
create index books_author_idx on public.books(author_id);
create index books_published_idx on public.books(status, published_at desc);

-- 인터뷰 답변: 말투 그대로 저장 ---------------------------------------------
create table public.interview_answers (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  question_id text not null,
  question text not null,
  answer text not null,
  created_at timestamptz not null default now(),
  unique (book_id, question_id)
);

-- 소재 카드 --------------------------------------------------------------
create table public.materials (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  type text not null check (type in ('scene', 'person', 'emotion', 'insight', 'quote', 'object', 'fact')),
  title text not null default '',
  content text not null,
  tags text[] not null default '{}',
  source text,
  created_at timestamptz not null default now()
);
create index materials_book_idx on public.materials(book_id);

-- 장(원고) --------------------------------------------------------------
create table public.chapters (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  no int not null,
  title text not null,
  summary text not null default '',
  material_ids uuid[] not null default '{}',
  content text not null default '',
  author_text text not null default '',
  source text not null default 'author' check (source in ('author', 'ai_polish', 'ai_assisted', 'ai_draft')),
  author_retention numeric not null default 1,
  updated_at timestamptz not null default now(),
  unique (book_id, no)
);

create table public.chapter_versions (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters(id) on delete cascade,
  version int not null,
  source text not null,
  content text not null,
  created_at timestamptz not null default now()
);

-- 리뷰·읽기 진행 ----------------------------------------------------------
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 300),
  created_at timestamptz not null default now(),
  unique (book_id, user_id)
);

create table public.reading_progress (
  user_id uuid not null references public.profiles(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  chapter_no int not null default 1,
  position numeric not null default 0,
  finished boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, book_id)
);

-- 공통 함수 ---------------------------------------------------------------
create or replace function public.is_book_owner(b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.books where id = b and author_id = (select auth.uid()));
$$;

create or replace function public.is_book_public(b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.books where id = b and status = 'published' and visibility in ('public', 'first_chapter'));
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;

create trigger books_touch before update on public.books for each row execute function public.touch_updated_at();
create trigger chapters_touch before update on public.chapters for each row execute function public.touch_updated_at();

-- 가입하면 프로필 자동 생성
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, nickname)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'nickname', ''), split_part(coalesce(new.email, '작가'), '@', 1)));
  return new;
end; $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- 행 단위 보안(RLS) -------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.books enable row level security;
alter table public.interview_answers enable row level security;
alter table public.materials enable row level security;
alter table public.chapters enable row level security;
alter table public.chapter_versions enable row level security;
alter table public.reviews enable row level security;
alter table public.reading_progress enable row level security;

create policy "profiles: 누구나 읽기" on public.profiles for select using (true);
create policy "profiles: 본인만 수정" on public.profiles for update using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "books: 공개 책 또는 내 책 읽기" on public.books for select
  using (author_id = (select auth.uid()) or (status = 'published' and visibility in ('public', 'first_chapter')));
create policy "books: 내 책 만들기" on public.books for insert with check (author_id = (select auth.uid()));
create policy "books: 내 책 수정" on public.books for update using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy "books: 내 책 삭제" on public.books for delete using (author_id = (select auth.uid()));

create policy "answers: 저자만" on public.interview_answers for all
  using (public.is_book_owner(book_id)) with check (public.is_book_owner(book_id));
create policy "materials: 저자만" on public.materials for all
  using (public.is_book_owner(book_id)) with check (public.is_book_owner(book_id));

create policy "chapters: 저자 또는 공개 범위 안에서 읽기" on public.chapters for select
  using (
    public.is_book_owner(book_id)
    or exists (select 1 from public.books b where b.id = book_id and b.status = 'published'
               and (b.visibility = 'public' or (b.visibility = 'first_chapter' and no = 1)))
  );
create policy "chapters: 저자만 쓰기" on public.chapters for insert with check (public.is_book_owner(book_id));
create policy "chapters: 저자만 수정" on public.chapters for update using (public.is_book_owner(book_id)) with check (public.is_book_owner(book_id));
create policy "chapters: 저자만 삭제" on public.chapters for delete using (public.is_book_owner(book_id));

create policy "versions: 저자만" on public.chapter_versions for all
  using (exists (select 1 from public.chapters c where c.id = chapter_id and public.is_book_owner(c.book_id)))
  with check (exists (select 1 from public.chapters c where c.id = chapter_id and public.is_book_owner(c.book_id)));

create policy "reviews: 공개 책 리뷰 읽기" on public.reviews for select using (public.is_book_public(book_id));
create policy "reviews: 로그인 사용자가 공개 책에 작성" on public.reviews for insert
  with check (user_id = (select auth.uid()) and public.is_book_public(book_id));
create policy "reviews: 본인 리뷰 수정" on public.reviews for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "reviews: 본인 리뷰 삭제" on public.reviews for delete using (user_id = (select auth.uid()));

create policy "progress: 본인만" on public.reading_progress for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 서재 목록용 뷰: 별점 평균·리뷰 수 포함 (호출자 권한으로 실행)
create view public.library_books with (security_invoker = true) as
  select b.id, b.title, b.subtitle, b.genre, b.logline, b.cover_style, b.cover_url, b.author_share, b.view_count,
         b.published_at, b.visibility, p.nickname as author_name,
         coalesce(avg(r.rating), 0)::numeric(3,1) as rating, count(r.id)::int as review_count
  from public.books b
  join public.profiles p on p.id = b.author_id
  left join public.reviews r on r.book_id = b.id
  where b.status = 'published' and b.visibility in ('public', 'first_chapter')
  group by b.id, p.nickname;

-- 파일 저장소: 표지(공개 읽기), 저자 폴더에만 쓰기
insert into storage.buckets (id, name, public) values ('covers', 'covers', true) on conflict (id) do nothing;
create policy "covers: 누구나 보기" on storage.objects for select using (bucket_id = 'covers');
create policy "covers: 내 폴더에 올리기" on storage.objects for insert
  with check (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "covers: 내 파일 바꾸기" on storage.objects for update
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
