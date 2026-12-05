-- 저자는 자기 책에 리뷰(별점)를 남길 수 없다
drop policy "reviews: 로그인 사용자가 공개 책에 작성" on public.reviews;
create policy "reviews: 로그인 사용자가 남의 공개 책에 작성" on public.reviews for insert
  with check (user_id = (select auth.uid()) and private.is_book_public(book_id) and not private.is_book_owner(book_id));
