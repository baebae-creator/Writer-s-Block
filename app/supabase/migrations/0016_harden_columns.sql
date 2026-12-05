-- replica-test 점검(2026-12-05)에서 재현된 구멍 막기
-- T1~T5: 저자가 자기 책의 author_share(수익 배분 근거)·view_count·toc·published_at을 직접 바꿀 수 있었다.
--        → books는 저자가 고쳐야 하는 열만 UPDATE 허용. 나머지는 트리거(security definer)만 쓴다.
-- T3:    chapters.author_retention에 5 같은 값을 넣어 저자 비율을 부풀릴 수 있었다 → 0~1로 제한.
-- T11:   남의 책에 쓴 리뷰의 book_id를 내 책으로 바꿔 '자기 책 리뷰 금지'를 우회할 수 있었다
--        → 수정할 때도 작성할 때와 같은 조건을 검사.
-- 덧붙여: API로는 쓰이지 않는 TRUNCATE·TRIGGER·REFERENCES 권한을 anon/authenticated에서 회수.

revoke update on public.books from authenticated;
grant update (title, subtitle, genre, one_liner, logline, status, visibility, assist_level, voice_profile,
              cover_style, cover_url, pdf_url, style_prompt_id, style_ref_ids, cover_primary, cover_secondary)
  on public.books to authenticated;

alter table public.chapters
  add constraint chapters_author_retention_range check (author_retention >= 0 and author_retention <= 1);

drop policy "reviews: 본인 리뷰 수정" on public.reviews;
create policy "reviews: 본인 리뷰 수정" on public.reviews for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and private.is_book_public(book_id) and not private.is_book_owner(book_id));

revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
