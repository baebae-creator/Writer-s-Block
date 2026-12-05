-- 저자 문장 비율(author_retention)을 앱이 보내는 값 대신 서버가 계산한다.
-- 근거: ai 함수가 저자 이름으로 남긴 AI 출력 기록(ai_generations.output_text, chapter_id).
-- 방법: 장 본문을 문장으로 나눠, 그 장에 대해 AI가 낸 문장과 '똑같은' 문장의 글자 수 비율을 AI 몫으로 본다.
--       저자가 고쳐 쓴 문장은 저자 몫(앱 src/lib/style.ts의 splitSentences·aiKeptRatio와 같은 규칙).
-- 막는 것: 앱을 거치지 않고 author_retention=1을 보내 수익 배분 근거(author_share)를 부풀리는 것.

-- 1) AI 기록 자체를 지우거나 바꿔서 피해 가지 못하게: 사용자는 반응(결과·최종본·평점)만 수정
revoke update on public.ai_generations from authenticated;
grant update (outcome, final_text, author_retention, rating, share_for_improvement) on public.ai_generations to authenticated;

-- 2) 계산 함수: 책 저자 본인의 AI 기록만 센다(남이 가짜 기록을 넣어 남의 비율을 깎지 못하게)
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
    where g.chapter_id = p_chapter and g.mode in ('coach', 'continue', 'polish')
  )
  select round(1 - coalesce(
           sum(length(m.s)) filter (where m.s in (select s from ai))::numeric / nullif(sum(length(m.s)), 0), 0), 3)
  from mine m;
$$;
revoke execute on function private.author_retention_for(uuid, uuid, text) from public, anon, authenticated;

-- 3) 장을 쓰거나 고칠 때마다 서버 값으로 덮어쓴다
create or replace function private.set_author_retention() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.author_retention := private.author_retention_for(new.id, new.book_id, new.content);
  if new.author_retention < 1 and new.source = 'author' then
    new.source := 'ai_assisted';
  end if;
  return new;
end; $$;
revoke execute on function private.set_author_retention() from public, anon, authenticated;

create trigger chapters_author_retention before insert or update of content, author_retention, source
  on public.chapters for each row execute function private.set_author_retention();
