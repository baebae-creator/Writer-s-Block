-- 문체 카드와 시스템 기본 프롬프트는 공개 참고 자료: 로그인 없이(MCP 포함) 읽기 허용
create policy style_refs_read_anon on public.style_refs for select to anon using (true);
create policy style_prompts_read_anon on public.style_prompts for select to anon using (owner_id is null);
