-- 내보내기(정식 PDF·EPUB·표지 파일 + 유페이퍼·출판사 투고) 권한.
-- 글 쓰기·이어 쓰기·읽기는 모두 무료이고, '내보내기'에서만 결제한다.
--   · 이 책만 정식 패키지 4,900원  → public.book_unlocks 에 그 책 한 권이 열린다
--   · 글로 Pro 월 3,000원          → private.has_active_subscription() (모든 책 열림)
-- 결제는 앱스토어·구글플레이(RevenueCat) → 웹훅(Edge Function)이 이 표에 기록한다. 앱은 읽기만 한다.

create table if not exists public.book_unlocks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  product_id text,
  store text,
  environment text,
  purchased_at timestamptz not null default now(),
  primary key (user_id, book_id)
);

alter table public.book_unlocks enable row level security;

drop policy if exists "book_unlocks: 본인만 읽기" on public.book_unlocks;
create policy "book_unlocks: 본인만 읽기" on public.book_unlocks for select to authenticated
  using (user_id = (select auth.uid()));

-- 이 프로젝트는 API 권한이 자동으로 붙지 않는다(0010 참고). 앱은 자기 잠금만 읽는다.
grant select on public.book_unlocks to authenticated;

-- 단건 구매 직전에 앱이 남기는 '구매 의도'(어느 책을 사려는지).
-- 웹훅에는 책 id가 실려 오지 않으므로, 결제 직전에 이 표에 적어 두고 웹훅이 가장 최근 것을 소비한다.
create table if not exists private.book_purchase_intents (
  user_id uuid not null references public.profiles(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  product_id text not null,
  created_at timestamptz not null default now()
);
create index if not exists book_purchase_intents_recent
  on private.book_purchase_intents (user_id, product_id, created_at desc);

-- 구매 의도 남기기(본인 책만). 웹훅이 읽을 수 있게 서버 전용 표에 넣는다.
create or replace function public.prepare_book_export_purchase(p_book_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then return false; end if;
  if not exists (select 1 from public.books b where b.id = p_book_id and b.author_id = uid) then
    return false;
  end if;
  -- 오래된 의도는 버린다(결제를 그만둔 기록이 나중 결제에 붙지 않게)
  delete from private.book_purchase_intents i
   where i.user_id = uid and i.created_at < now() - interval '2 hours';
  insert into private.book_purchase_intents (user_id, book_id, product_id)
  values (uid, p_book_id, 'glow_book_export_4900');
  return true;
end;
$$;
revoke execute on function public.prepare_book_export_purchase(uuid) from public, anon;
grant execute on function public.prepare_book_export_purchase(uuid) to authenticated;

-- 웹훅(서버) 전용: 대기 중인 구매 의도를 읽고, 잠금을 푼 뒤 지운다. 앱 역할은 실행할 수 없다.
create or replace function public.pending_book_purchase_intent(p_user_id uuid, p_product_id text)
returns uuid
language sql stable security definer set search_path = '' as $$
  select i.book_id from private.book_purchase_intents i
   where i.user_id = p_user_id and i.product_id = p_product_id
   order by i.created_at desc
   limit 1;
$$;
revoke execute on function public.pending_book_purchase_intent(uuid, text) from public, anon, authenticated;
grant execute on function public.pending_book_purchase_intent(uuid, text) to service_role;

create or replace function public.clear_book_purchase_intent(p_user_id uuid, p_product_id text, p_book_id uuid)
returns void
language sql security definer set search_path = '' as $$
  delete from private.book_purchase_intents i
   where i.user_id = p_user_id and i.product_id = p_product_id and i.book_id = p_book_id;
$$;
revoke execute on function public.clear_book_purchase_intent(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.clear_book_purchase_intent(uuid, text, uuid) to service_role;

-- 이 책 한 권이 열려 있는가(단건 구매)
create or replace function private.book_unlocked(p_book_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.book_unlocks u
     where u.user_id = (select auth.uid()) and u.book_id = p_book_id
  );
$$;
revoke execute on function private.book_unlocked(uuid) from public, anon;
grant execute on function private.book_unlocked(uuid) to authenticated;

-- 내보내기 가능 여부: 글로 Pro 구독자이거나, 이 책을 단건으로 산 저자.
-- 앱은 이 함수 결과만 보고 결제 화면을 띄운다(서버 파일 생성은 그대로 동작한다).
create or replace function public.has_export_access(p_book_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null
     and exists (select 1 from public.books b
                  where b.id = p_book_id and b.author_id = (select auth.uid()))
     and (private.has_active_subscription() or private.book_unlocked(p_book_id));
$$;
revoke execute on function public.has_export_access(uuid) from public, anon;
grant execute on function public.has_export_access(uuid) to authenticated;

-- 화면 표시용: 이 책이 왜 열렸는지(Pro / 단건 / 아직 안 열림)
create or replace function public.export_access(p_book_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pro', private.has_active_subscription(),
    'unlocked', private.book_unlocked(p_book_id),
    'allowed', (select auth.uid()) is not null
               and exists (select 1 from public.books b
                            where b.id = p_book_id and b.author_id = (select auth.uid()))
               and (private.has_active_subscription() or private.book_unlocked(p_book_id))
  );
$$;
revoke execute on function public.export_access(uuid) from public, anon;
grant execute on function public.export_access(uuid) to authenticated;
