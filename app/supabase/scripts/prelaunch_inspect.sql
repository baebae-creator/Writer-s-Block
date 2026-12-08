-- 글로(GLOW) 오픈 전 점검 — 읽기 전용
--
-- 지금은 비공개 테스트 중이라 아무것도 지우지 않는다. 이 파일은 현황만 본다.
-- Supabase 대시보드 → SQL Editor 에 통째로 붙여 실행하거나,
--   psql "$SUPABASE_DB_URL" -f supabase/scripts/prelaunch_inspect.sql
-- 로 실행한다. (SELECT만 있다)

-- 1) 계정·작품 규모 ---------------------------------------------------------
select
  (select count(*) from auth.users)                                as 계정,
  (select count(*) from auth.users where is_anonymous)             as 익명계정,
  (select count(*) from auth.users where email is not null)        as 이메일계정,
  (select count(*) from public.books)                              as 작품,
  (select count(*) from public.chapters)                           as 장,
  (select count(*) from public.interview_answers)                  as 인터뷰답,
  (select count(*) from public.ai_generations)                     as AI기록,
  (select count(*) from public.reviews)                            as 리뷰;

-- 2) 계정별 현황 ------------------------------------------------------------
select
  u.id,
  coalesce(u.email, '(익명)')                                     as 이메일,
  u.is_anonymous                                                  as 익명,
  u.created_at::date                                              as 가입일,
  greatest(u.last_sign_in_at, u.created_at)::date                 as 최근접속,
  (select count(*) from public.books b where b.author_id = u.id)  as 작품수,
  (select count(*) from public.ai_generations g where g.user_id = u.id) as AI호출,
  case
    when u.email = 'qkdehdeld@gmail.com' then '운영자'
    when u.email = 'glow.reviewer@baebae.app' then '스토어 검토용'
    when u.is_anonymous then '익명(테스터 기기)'
    else '기타'
  end                                                             as 구분
from auth.users u
order by u.created_at;

-- 3) 작품별 현황 (테스트 흔적 표시) ----------------------------------------
select
  b.id,
  b.title,
  b.genre,
  b.status,
  b.created_at::date                                              as 만든날,
  coalesce(u.email, '(익명)')                                     as 글쓴이,
  (select count(*) from public.chapters c where c.book_id = b.id) as 장수,
  (select count(*) from public.chapters c where c.book_id = b.id and length(trim(c.content)) > 0) as 쓴장,
  (select coalesce(sum(length(c.content)), 0) from public.chapters c where c.book_id = b.id)      as 글자,
  (select count(*) from public.reviews r where r.book_id = b.id)  as 리뷰,
  case
    when b.title like '잠금 점검%' then '점검용'
    when b.title = 'ibiqzc' then '무작위 제목'
    when (select count(*) from public.chapters c where c.book_id = b.id and length(trim(c.content)) > 0) = 0
      then '빈 작품'
    else ''
  end                                                             as 비고
from public.books b
join auth.users u on u.id = b.author_id
order by b.created_at;

-- 4) 같은 제목이 여러 번 만들어진 작품(중복 테스트 흔적) -------------------
select title, count(*) as 개수, array_agg(id) as ids
from public.books
group by title
having count(*) > 1
order by 2 desc;

-- 5) 저장소(표지·내보내기 파일) --------------------------------------------
select bucket_id, count(*) as 파일수, coalesce(sum((metadata->>'size')::bigint), 0) as 바이트
from storage.objects
group by bucket_id;

-- 6) 결제·구독 (있으면 지우면 안 되는 계정 표시) ---------------------------
select * from public.subscriptions limit 50;
