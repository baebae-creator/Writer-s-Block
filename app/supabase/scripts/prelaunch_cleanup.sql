-- 글로(GLOW) 정식 오픈 직전 — 가계정·테스트 데이터 정리
--
-- ⚠️ 지금 실행하지 마세요. 비공개 테스트 중에는 이 파일을 열어 보기만 한다.
--    실행은 정식 오픈 직전, 최종 확인을 받은 뒤 한 번만.
--
-- 하는 일
--   1) (항상) 지울 대상을 미리보기로 보여 준다 — 아무것도 지우지 않는다.
--   2) 확인 값을 넣었을 때만 실제로 지운다.
--        - 익명 계정(테스터 기기)과 그 계정의 작품·장·AI 기록·리뷰 (auth.users 삭제 → 연쇄 삭제)
--        - 운영자 계정에 남은 '점검용/무작위/빈' 테스트 작품
--        - 지운 계정의 표지·내보내기 파일(storage)
--
-- 지우지 않는 것 (기본값)
--   - 이메일로 가입한 계정: 운영자 qkdehdeld@gmail.com, 스토어 검토용 glow.reviewer@baebae.app
--   - 구독·결제 기록이 있는 계정
--   - KEEP 목록에 적은 계정
--
-- 실행 순서 (Supabase SQL Editor)
--   1. 이 파일의 1) 미리보기까지만 실행해 수와 목록을 확인한다.
--   2. 지울 계정 중 남길 것이 있으면 아래 KEEP 배열에 uuid를 적는다.
--   3. 확인 값을 넣고 2)를 실행한다.
--        select set_config('glow.cleanup_confirm', 'DELETE', false);
--   4. 백업: 실행 전 Dashboard → Database → Backups 에서 스냅샷을 남긴다.

-- ============================================================================
-- 1) 미리보기 (읽기만 — 여러 번 실행해도 안전)
-- ============================================================================

-- 남길 계정 (여기에 uuid를 추가)
create temp table if not exists _keep_users (id uuid primary key);
-- 예: insert into _keep_users values ('00000000-0000-0000-0000-000000000000') on conflict do nothing.

-- 지울 계정: 익명 + 이메일 없음 + KEEP 아님 + 구독 아님
create temp table if not exists _cleanup_users on commit drop as
select u.id, u.created_at,
       (select count(*) from public.books b where b.author_id = u.id) as books
from auth.users u
where u.is_anonymous
  and coalesce(u.email, '') = ''
  and not exists (select 1 from _keep_users k where k.id = u.id)
  and not exists (select 1 from public.subscriptions s where s.user_id = u.id);

-- 지울 작품: 지울 계정의 모든 작품 + 운영자에게 남은 테스트 작품
create temp table if not exists _cleanup_books on commit drop as
select b.id, b.title, b.author_id
from public.books b
where b.author_id in (select id from _cleanup_users)
   or (
     -- 이메일 계정(운영자·검토자)에 남은 테스트 흔적만
     b.author_id in (select id from auth.users where email is not null)
     and (
       b.title like '잠금 점검%'
       or b.title = 'ibiqzc'
       or not exists (
         select 1 from public.chapters c
         where c.book_id = b.id and length(trim(c.content)) > 0
       )
     )
   );

select '지울 계정' as 구분, count(*) as 수 from _cleanup_users
union all
select '지울 작품', count(*) from _cleanup_books;

select u.id, u.created_at::date as 가입일,
       (select count(*) from public.books b where b.author_id = u.id) as 작품수
from _cleanup_users u
order by u.created_at;

select b.id, b.title,
       (select count(*) from public.chapters c where c.book_id = b.id and length(trim(c.content)) > 0) as 쓴장
from _cleanup_books b
order by b.title;

-- ============================================================================
-- 2) 실제 삭제 (확인 값을 넣었을 때만)
-- ============================================================================
do $$
declare
  n_users int;
  n_books int;
  n_files int;
begin
  if coalesce(current_setting('glow.cleanup_confirm', true), '') <> 'DELETE' then
    raise notice '미리보기만 했습니다. 실제로 지우려면 select set_config(''glow.cleanup_confirm'', ''DELETE'', false); 를 먼저 실행하세요.';
    return;
  end if;

  select count(*) into n_users from _cleanup_users;
  select count(*) into n_books from _cleanup_books;

  -- 파일 먼저(계정이 지워지면 폴더 이름만 남아 찾기 어렵다).
  delete from storage.objects o
   where o.bucket_id in ('covers', 'exports')
     and (storage.foldername(o.name))[1] in (select id::text from _cleanup_users);
  get diagnostics n_files = row_count;

  -- 작품은 계정 삭제로도 연쇄되지만, 운영자 계정의 테스트 작품은 따로 지운다.
  delete from public.books b where b.id in (select id from _cleanup_books);

  -- 계정 삭제 → profiles → books → chapters/versions/reviews/progress, ai_generations, 인터뷰가 연쇄 삭제된다.
  delete from auth.users u where u.id in (select id from _cleanup_users);
  get diagnostics n_users = row_count;

  raise notice '정리 완료: 계정 %개, 작품 %개, 파일 %개', n_users, n_books, n_files;
end $$;

-- ============================================================================
-- 3) 정리 후 확인
-- ============================================================================
select
  (select count(*) from auth.users)                as 남은계정,
  (select count(*) from auth.users where is_anonymous) as 남은익명,
  (select count(*) from public.books)              as 남은작품,
  (select count(*) from public.chapters)           as 남은장,
  (select count(*) from public.reviews)            as 남은리뷰;

-- 정리 후에도 남아 있으면 안 되는 빈 작품·점검 작품
select id, title, created_at::date
from public.books
where title like '잠금 점검%' or title = 'ibiqzc'
   or not exists (select 1 from public.chapters c where c.book_id = books.id and length(trim(c.content)) > 0);
