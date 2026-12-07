-- 단건 내보내기 가격 변경: 4,900원 → 3,900원 (상품 id `glow_book_export_3900`).
-- 앱이 결제 직전에 남기는 구매 의도의 product_id를 새 상품 id로 바꾼다.
-- 웹훅(`revenuecat-webhook`)의 BOOK_EXPORT_PRODUCT와 반드시 같아야 한다.
-- 스키마는 바뀌지 않는다(함수 본문만 교체).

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
  values (uid, p_book_id, 'glow_book_export_3900');
  return true;
end;
$$;
revoke execute on function public.prepare_book_export_purchase(uuid) from public, anon;
grant execute on function public.prepare_book_export_purchase(uuid) to authenticated;
