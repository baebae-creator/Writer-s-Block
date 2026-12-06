-- 무료 작품 생성: 하루 1회(Asia/Seoul 자정 기준). 글로 Pro는 무제한.
-- 무료 사용자가 같은 날(KST) 두 번째 '새 작품'을 만들려 하면 서버(ai 함수)가 402로 막고, 앱이 구독 화면으로 안내한다.
-- 이미 시작한 작품의 장 쓰기(write_chapter)·이어 쓰기(continue_book)·합본(compile)은 막지 않는다
-- (책을 쓰다가 중간에 막히면 안 되므로 '새 작품 생성'만 센다).
create table if not exists private.daily_creations (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,          -- Asia/Seoul 기준 날짜
  book_id uuid,               -- 그날 처음 만든 작품. 같은 작품으로 다시 부르면 통과(재시도·배치 이어받기)
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- 오늘(KST) 무료 작품 생성을 이미 썼는가
create or replace function private.free_creation_used_today() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.daily_creations d
     where d.user_id = (select auth.uid())
       and d.day = (now() at time zone 'Asia/Seoul')::date
  );
$$;
grant execute on function private.free_creation_used_today() to authenticated;
revoke execute on function private.free_creation_used_today() from public, anon;

-- 오늘 몫의 무료 작품 생성 1회를 잡는다(원자적: 동시에 두 번 불러도 한 번만 통과).
-- 같은 book_id로 다시 부르면 통과한다 — 실패 후 재시도, 20장 배치의 첫 묶음 다시 부르기 등.
create or replace function public.claim_daily_creation(p_book_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  today date := (now() at time zone 'Asia/Seoul')::date;
  claimed uuid;
  hit boolean := false;
  pro boolean;
  locked_message text := '오늘 무료 작품 만들기(하루 1회)를 다 썼어요. 글로 Pro로는 작품을 무제한으로 만들 수 있어요.';
begin
  if uid is null then
    return jsonb_build_object('allowed', false, 'code', 'login_required',
      'message', '로그인이 필요합니다.', 'pro', false, 'used', 0, 'limit', 1, 'day', today);
  end if;

  pro := private.has_active_subscription();

  select true, d.book_id into hit, claimed
    from private.daily_creations d
   where d.user_id = uid and d.day = today;

  -- 구독자(글로 Pro)는 무제한. 오늘 쓴 기록이 있어도 막지 않는다.
  if pro then
    return jsonb_build_object('allowed', true, 'pro', true, 'code', 'pro',
      'used', case when hit then 1 else 0 end, 'limit', 1, 'day', today);
  end if;

  if hit then
    return jsonb_build_object(
      'allowed', claimed is not distinct from p_book_id,
      'pro', false,
      'used', 1, 'limit', 1, 'day', today,
      'book_id', claimed,
      'code', case when claimed is not distinct from p_book_id then 'already_claimed' else 'daily_free_limit' end,
      'message', case when claimed is not distinct from p_book_id then null else locked_message end);
  end if;

  -- 오늘 첫 생성: 잡아 둔다. (동시 요청이면 한 쪽만 들어간다)
  insert into private.daily_creations (user_id, day, book_id)
  values (uid, today, p_book_id)
  on conflict (user_id, day) do nothing;

  select true, d.book_id into hit, claimed
    from private.daily_creations d
   where d.user_id = uid and d.day = today;

  if hit and claimed is not distinct from p_book_id then
    return jsonb_build_object('allowed', true, 'pro', false, 'code', 'claimed',
      'used', 1, 'limit', 1, 'day', today, 'book_id', claimed);
  end if;

  return jsonb_build_object('allowed', false, 'pro', false, 'code', 'daily_free_limit',
    'used', 1, 'limit', 1, 'day', today, 'book_id', claimed, 'message', locked_message);
end;
$$;
revoke execute on function public.claim_daily_creation(uuid) from public, anon;
grant execute on function public.claim_daily_creation(uuid) to authenticated;

-- 오늘 잡아 둔 몫을 놓아준다. AI가 안전 정책 등으로 아무 장도 쓰지 못했을 때, 오늘의 무료 1회를 잃지 않게.
-- (아무 장도 없는 그 작품만 놓아준다 — 쓰다 만 책으로는 남용할 수 없다)
create or replace function public.release_daily_creation(p_book_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  if uid is null then return false; end if;
  if exists (select 1 from public.chapters c where c.book_id = p_book_id) then return false; end if;
  delete from private.daily_creations d
   where d.user_id = uid and d.day = today and d.book_id is not distinct from p_book_id;
  return found;
end;
$$;
revoke execute on function public.release_daily_creation(uuid) from public, anon;
grant execute on function public.release_daily_creation(uuid) to authenticated;

-- 앱 화면 표시용: 오늘 무료 작품 생성 상태(남은 횟수 표시·구독 안내).
-- private.daily_creations는 private 스키마라 앱 역할이 직접 읽지 못하므로 definer로 감싼다(본인 것만 본다).
create or replace function public.creation_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pro', private.has_active_subscription(),
    'used', case when private.free_creation_used_today() then 1 else 0 end,
    'limit', 1,
    'day', (now() at time zone 'Asia/Seoul')::date,
    'book_id', (select d.book_id from private.daily_creations d
                 where d.user_id = (select auth.uid())
                   and d.day = (now() at time zone 'Asia/Seoul')::date));
$$;
revoke execute on function public.creation_status() from public, anon;
grant execute on function public.creation_status() to authenticated;
