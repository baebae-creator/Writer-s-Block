-- 표지 색(앱에서 그리는 표지) + 공개 안전장치 + 서재 뷰에 표지 정보 추가
alter table public.books
  add column cover_primary text not null default '#F4EFE6' check (cover_primary ~ '^#[0-9A-Fa-f]{6}$'),
  add column cover_secondary text not null default '#2E3A3F' check (cover_secondary ~ '^#[0-9A-Fa-f]{6}$');
alter table public.books add constraint books_cover_style_check
  check (cover_style in ('minimal', 'classic', 'bold', 'poetry', 'gradient', 'photo'));

-- 쓴 장이 하나도 없으면 공개할 수 없다. 공개 시각과 저자 문장 비율은 서버가 계산한다.
create or replace function private.before_publish() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  written int;
  share numeric;
begin
  if new.status = 'published' and (old.status is distinct from 'published') then
    select count(*) filter (where length(trim(content)) > 0),
           coalesce(sum(length(content) * author_retention) / nullif(sum(length(content)), 0), 1)
      into written, share
      from public.chapters where book_id = new.id;
    if written = 0 then
      raise exception '쓴 장이 없는 책은 공개할 수 없습니다.';
    end if;
    new.published_at := now();
    new.author_share := round(share, 3);
  end if;
  return new;
end; $$;
revoke execute on function private.before_publish() from public, anon, authenticated;
create trigger books_before_publish before update on public.books
  for each row execute function private.before_publish();

drop view if exists public.library_books;
create view public.library_books with (security_invoker = true) as
  select b.id, b.title, b.subtitle, b.genre, b.logline, b.cover_style, b.cover_url,
         b.cover_primary, b.cover_secondary, b.author_share, b.view_count,
         b.published_at, b.visibility, p.nickname as author_name,
         coalesce(avg(r.rating), 0)::numeric(3,1) as rating, count(r.id)::int as review_count
  from public.books b
  join public.profiles p on p.id = b.author_id
  left join public.reviews r on r.book_id = b.id
  where b.status = 'published' and b.visibility in ('public', 'first_chapter')
  group by b.id, p.nickname;
