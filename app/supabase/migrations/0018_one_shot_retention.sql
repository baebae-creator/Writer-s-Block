-- 한 방 생성(one_shot)은 ai 함수가 장마다 mode='draft' 기록을 남긴다.
-- 0017의 저자 문장 비율 계산이 'coach','continue','polish'만 AI 몫으로 세고 있어서,
-- 한 방에 만들어진 책이 '저자가 100% 쓴 책'으로 계산되는 문제를 막는다(수익 배분 근거를 정확히).
create or replace function private.author_retention_for(p_chapter uuid, p_book uuid, p_content text)
returns numeric language sql stable security definer set search_path = '' as $$
  with sents as (
    select trim(s) s from regexp_split_to_table(coalesce(p_content, ''), '(?<=[.!?。])\s+|\n+') s
  ), mine as (select s from sents where s <> ''),
  ai as (
    select distinct trim(s) s
    from public.ai_generations g
    join public.books b on b.id = p_book and g.user_id = b.author_id
    cross join lateral regexp_split_to_table(coalesce(g.output_text, ''), '(?<=[.!?。])\s+|\n+') s
    where g.chapter_id = p_chapter and g.mode in ('coach', 'continue', 'polish', 'draft')
  )
  select round(1 - coalesce(
           sum(length(m.s)) filter (where m.s in (select s from ai))::numeric / nullif(sum(length(m.s)), 0), 0), 3)
  from mine m;
$$;
revoke execute on function private.author_retention_for(uuid, uuid, text) from public, anon, authenticated;

-- 이미 만들어진 장들도 다시 계산한다(한 방 생성 기능을 켜기 전에 만든 책은 영향 없음).
update public.chapters c
   set author_retention = private.author_retention_for(c.id, c.book_id, c.content)
 where c.source = 'ai_draft';
