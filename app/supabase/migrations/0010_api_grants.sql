-- 이 프로젝트는 새 테이블에 API 권한이 자동으로 붙지 않는다. 필요한 것만 명시적으로 준다(행 범위는 RLS가 정한다).
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.books to authenticated;
grant select, insert, update, delete on public.interview_answers to authenticated;
grant select, insert, update, delete on public.materials to authenticated;
grant select, insert, update, delete on public.chapters to authenticated;
grant select, insert, update, delete on public.chapter_versions to authenticated;
grant select, insert, update, delete on public.reviews to authenticated;
grant select, insert, update, delete on public.reading_progress to authenticated;
grant select, insert, update on public.ai_generations to authenticated;
grant select on public.subscriptions to authenticated;
grant select on public.library_books to authenticated;
grant select on public.style_refs to anon, authenticated;
grant select on public.style_prompts to anon;
grant select, insert, update, delete on public.style_prompts to authenticated;
-- revenuecat_events: 앱에는 권한 없음(서버 키 전용)
