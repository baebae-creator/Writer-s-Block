-- 운영자(관리자) 화면: 신고 처리·의견 확인·전체 통계
-- ⚠ 적용 전: 아래 '<관리자 이메일>'을 운영자가 직접 정한 이메일로 바꾼다(본인 확인 후 적용).
-- 관리자 = private.admins에 있는 이메일 + 이메일 인증을 마친 계정(미인증 가입으로 관리자 권한을 얻지 못하게)
create table private.admins (email text primary key, added_at timestamptz not null default now());
insert into private.admins (email) values ('<관리자 이메일>');

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u join private.admins a on lower(a.email) = lower(u.email)
    where u.id = (select auth.uid()) and u.email_confirmed_at is not null);
$$;
revoke execute on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

create or replace function public.am_i_admin() returns boolean
language sql stable security invoker set search_path = '' as $$ select private.is_admin(); $$;
revoke execute on function public.am_i_admin() from public, anon;
grant execute on function public.am_i_admin() to authenticated;

-- 신고·의견: 관리자는 모두 보고 상태(status)만 바꾼다
create policy "reports: 관리자 보기" on public.reports for select to authenticated using (private.is_admin());
create policy "reports: 관리자 처리" on public.reports for update to authenticated using (private.is_admin()) with check (private.is_admin());
grant update (status) on public.reports to authenticated;
create policy "feedback: 관리자 보기" on public.feedback for select to authenticated using (private.is_admin());
create policy "feedback: 관리자 처리" on public.feedback for update to authenticated using (private.is_admin()) with check (private.is_admin());
grant update (status) on public.feedback to authenticated;

-- 조치: 관리자는 책을 서재에서 내리고(공개 상태로는 못 바꿈), 리뷰를 지울 수 있다
create policy "books: 관리자 보기" on public.books for select to authenticated using (private.is_admin());
create policy "books: 관리자 공개 중단" on public.books for update to authenticated
  using (private.is_admin()) with check (private.is_admin() and status <> 'published');
create policy "reviews: 관리자 보기" on public.reviews for select to authenticated using (private.is_admin());
create policy "reviews: 관리자 삭제" on public.reviews for delete to authenticated using (private.is_admin());

-- 전체 통계(관리자만 값이 나온다, 개인 식별 정보 없이 숫자만)
create or replace function private.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception '관리자만 볼 수 있습니다.';
  end if;
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'users_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'books', (select count(*) from public.books),
    'published', (select count(*) from public.books where status = 'published'),
    'chapters_written', (select count(*) from public.chapters where length(trim(content)) > 0),
    'subscribers', (select count(*) from public.subscriptions where expires_at > now()),
    'free_passes_30d', (select count(*) from public.read_passes where created_at > now() - interval '30 days'),
    'ai_calls_24h', (select count(*) from public.ai_generations where created_at > now() - interval '24 hours'),
    'ai_adopt_rate', (select round(avg(case when outcome in ('accepted','edited') then 1 else 0 end)::numeric, 3)
                      from public.ai_generations where outcome <> 'pending'),
    'open_reports', (select count(*) from public.reports where status = 'open'),
    'new_feedback', (select count(*) from public.feedback where status = 'new'));
end; $$;
revoke execute on function private.admin_stats() from public, anon;
grant execute on function private.admin_stats() to authenticated;
create or replace function public.admin_stats() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.admin_stats(); $$;
revoke execute on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;
