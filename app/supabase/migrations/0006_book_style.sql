-- 책마다 적용한 문체 프롬프트와 참고 작가(기법만 차용, 최대 5명)
alter table public.books
  add column style_prompt_id uuid references public.style_prompts(id) on delete set null,
  add column style_ref_ids uuid[] not null default '{}'
    check (cardinality(style_ref_ids) <= 5);
create index books_style_prompt_idx on public.books (style_prompt_id);
