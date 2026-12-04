-- ============================================================
-- 0003 문체 라이브러리 + 장르별 문체 프롬프트 + AI 결과물 데이터 축적
-- ============================================================

-- 1) 참고 작가 문체 카드 (장르별 최대 100명까지 rank로 관리)
--    원문은 저장하지 않는다. 문체의 '특징'(수치·기법 태그·설명)만 저장한다.
create table public.style_refs (
  id uuid primary key default gen_random_uuid(),
  genre text not null,                       -- essay, novel, poetry, philosophy, memoir, practical, travel, screenplay, children
  rank int not null check (rank between 1 and 100),
  author_name text not null,
  era text,                                  -- 예: '1930년대', '20세기 후반'
  country text,
  copyright text not null default 'copyrighted'
    check (copyright in ('public_domain','copyrighted')),
  traits jsonb not null default '{}'::jsonb, -- {avg_sentence_len, ending, pov, devices[], rhythm, imagery, ...}
  technique_tags text[] not null default '{}',
  summary text,                              -- 문체 설명 (자체 작성, 인용 없음)
  analysis_source text not null default 'manual'
    check (analysis_source in ('manual','text_analysis','licensed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (genre, rank),
  unique (genre, author_name)
);

-- 2) 장르별 문체 프롬프트 (시스템 기본값 + 사용자 개인 프롬프트, 버전 관리)
create table public.style_prompts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade, -- null = 시스템 기본 프롬프트
  genre text not null,
  title text not null,
  prompt text not null check (char_length(prompt) <= 4000),
  style_ref_ids uuid[] not null default '{}', -- 참고할 문체 카드 (기법만 차용)
  version int not null default 1,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index style_prompts_genre_idx on public.style_prompts (genre, owner_id);

-- 3) AI 결과물 기록 (모든 생성 결과가 데이터로 쌓인다)
create table public.ai_generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid references public.books(id) on delete set null,
  chapter_id uuid references public.chapters(id) on delete set null,
  genre text not null,
  mode text not null check (mode in ('coach','continue','polish','draft','interview','material')),
  style_prompt_id uuid references public.style_prompts(id) on delete set null,
  style_ref_ids uuid[] not null default '{}',
  prompt_snapshot text,          -- 실제로 보낸 프롬프트 (버전이 바뀌어도 재현 가능)
  input_text text,
  output_text text not null,
  model text,                    -- 라우터가 고른 모델
  tokens_in int, tokens_out int,
  cost_krw numeric(10,2),
  -- 사용자 반응 = 품질 데이터
  outcome text not null default 'pending'
    check (outcome in ('pending','accepted','edited','rejected')),
  final_text text,               -- 저자가 고친 최종본
  author_retention numeric(5,2), -- 최종본 중 저자 문장 비율
  rating smallint check (rating between 1 and 5),
  share_for_improvement boolean not null default false, -- 서비스 개선용 사용 동의 (기본 꺼짐)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_generations_user_idx on public.ai_generations (user_id, created_at desc);
create index ai_generations_prompt_idx on public.ai_generations (style_prompt_id);
create index ai_generations_book_idx on public.ai_generations (book_id);
create index ai_generations_chapter_idx on public.ai_generations (chapter_id);

create trigger style_refs_touch before update on public.style_refs
  for each row execute function public.touch_updated_at();
create trigger style_prompts_touch before update on public.style_prompts
  for each row execute function public.touch_updated_at();
create trigger ai_generations_touch before update on public.ai_generations
  for each row execute function public.touch_updated_at();

-- RLS
alter table public.style_refs enable row level security;
alter table public.style_prompts enable row level security;
alter table public.ai_generations enable row level security;

-- 문체 카드: 로그인 사용자는 읽기만, 쓰기는 서버(service role)만
create policy style_refs_read on public.style_refs for select to authenticated using (true);

-- 프롬프트: 시스템 기본값은 모두 읽기, 개인 프롬프트는 본인만
create policy style_prompts_read on public.style_prompts for select to authenticated
  using (owner_id is null or owner_id = (select auth.uid()));
create policy style_prompts_insert on public.style_prompts for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy style_prompts_update on public.style_prompts for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy style_prompts_delete on public.style_prompts for delete to authenticated
  using (owner_id = (select auth.uid()));

-- 생성 기록: 본인만 읽고, 쓰고, 반응(채택/수정/평점)을 갱신
create policy ai_gen_read on public.ai_generations for select to authenticated
  using (user_id = (select auth.uid()));
create policy ai_gen_insert on public.ai_generations for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy ai_gen_update on public.ai_generations for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 4) 프롬프트 성과 집계 (동의한 기록만, 개인 식별 정보 없음) — 서버 전용
create view private.style_prompt_stats as
select g.genre, g.style_prompt_id, g.mode,
       count(*) as n,
       avg(case when g.outcome in ('accepted','edited') then 1 else 0 end)::numeric(4,3) as adopt_rate,
       avg(g.author_retention)::numeric(5,2) as avg_retention,
       avg(g.rating)::numeric(3,2) as avg_rating
from public.ai_generations g
where g.share_for_improvement
group by 1,2,3;
revoke all on private.style_prompt_stats from anon, authenticated;

-- ============================================================
-- 시드: 장르별 시스템 기본 프롬프트 (9개)
-- 원칙: 저자의 문체가 1순위, 참고 작가는 '기법'만 빌린다
-- ============================================================
insert into public.style_prompts (owner_id, genre, title, prompt) values
(null,'essay','에세이 기본','저자의 문체 프로필(문장 길이, 종결어미, 1인칭 표현)을 먼저 따른다. 구체적 장면 하나에서 시작해 생각으로 넓히고, 결론을 단정하지 않는다. 형용사보다 동사와 사물로 말한다. 참고 작가의 기법은 구조에만 쓰고 표현을 흉내 내지 않는다.'),
(null,'novel','소설 기본','저자의 문장 호흡을 유지한다. 설명 대신 장면과 행동으로 보여 준다. 시점을 장면 안에서 바꾸지 않는다. 대사는 짧게, 인물마다 말버릇을 다르게 한다.'),
(null,'poetry','시 기본','저자가 쓴 행과 연을 고치지 않고 제안만 한다. 하나의 중심 이미지를 끝까지 밀고 간다. 설명하는 행을 줄이고 리듬(반복, 음보)을 살핀다.'),
(null,'philosophy','철학 기본','저자의 질문을 한 문장으로 다시 세우고, 반론을 스스로 제기한 뒤 답한다. 경험 사례 하나를 논증의 축으로 삼는다. 전문 용어는 처음 나올 때 풀어 쓴다.'),
(null,'memoir','회고록 기본','시간 순서보다 전환점 순서로 배치한다. 그때의 나와 지금의 나를 구분해 쓴다. 실명과 사실관계는 저자가 확인한 것만 쓴다.'),
(null,'practical','실용서 기본','한 장에 한 가지 행동만 남긴다. 저자의 실패 사례를 먼저 보여 주고 방법을 제시한다. 숫자와 단계는 저자가 준 자료에서만 가져온다.'),
(null,'travel','여행기 기본','장소 정보보다 그곳에서 달라진 감각을 쓴다. 오감 중 두 가지 이상을 한 장면에 넣는다. 현지 정보는 저자가 직접 겪은 것만 쓴다.'),
(null,'screenplay','시나리오 기본','S#번호. 장소 / 시간 형식을 지킨다. 지문은 현재형, 카메라에 보이는 것만 쓴다. 대사는 저자 경험 속 실제 말투를 살린다.'),
(null,'children','동화 기본','짧은 문장과 반복 구조를 쓴다. 어려운 낱말은 쉬운 말로 바꾸되 저자의 따뜻한 말투를 유지한다. 교훈을 직접 말하지 않는다.');

-- ============================================================
-- 시드: 공유저작물(사후 저작권 만료) 작가 문체 카드 — 출발점
-- ============================================================
insert into public.style_refs (genre, rank, author_name, era, country, copyright, technique_tags, summary, traits) values
('poetry',1,'김소월','1920년대','한국','public_domain',
  array['민요조 율격','반복과 후렴','여성 화자','정한(情恨)'],
  '7·5조에 가까운 민요 율격과 반복으로 이별의 감정을 절제해 전한다.',
  '{"rhythm":"3음보 민요조","pov":"1인칭 화자","devices":["반복","반어","수미상관"]}'),
('poetry',2,'윤동주','1940년대','한국','public_domain',
  array['자기 성찰','고백체','부끄러움 모티프','자연 이미지'],
  '하늘·별·바람 같은 단순한 자연 이미지로 내면의 부끄러움과 다짐을 고백한다.',
  '{"pov":"1인칭 고백","devices":["대조","상징"],"tone":"담담함"}'),
('poetry',3,'한용운','1920년대','한국','public_domain',
  array['역설','경어체','님의 상징','산문시 호흡'],
  '높임말 어조와 역설로 부재하는 대상을 향한 믿음을 노래한다.',
  '{"ending":"경어체","devices":["역설","상징"],"line":"긴 산문시 행"}'),
('poetry',4,'이육사','1930~40년대','한국','public_domain',
  array['강건한 남성적 어조','상징적 공간','미래 지향'],
  '절제된 남성적 어조와 광야·절정 같은 극한의 공간 이미지로 의지를 드러낸다.',
  '{"tone":"강건","devices":["상징","대구"]}'),
('novel',1,'현진건','1920년대','한국','public_domain',
  array['반어적 결말','사실주의 묘사','하루 구성'],
  '하루 같은 짧은 시간 안에 사건을 몰고 가다 반어적 결말로 비극을 드러낸다.',
  '{"pov":"3인칭","devices":["반어","복선"],"structure":"압축된 시간"}'),
('novel',2,'김유정','1930년대','한국','public_domain',
  array['해학','토속어','순박한 1인칭 화자','구어체'],
  '어수룩한 화자의 입을 빌려 가난한 농촌의 현실을 웃음으로 보여 준다.',
  '{"pov":"1인칭 관찰","devices":["해학","역순행 구성"],"diction":"강원 토속어"}'),
('novel',3,'이효석','1930년대','한국','public_domain',
  array['서정적 묘사','시적 문장','자연과 감각'],
  '달밤·메밀꽃 같은 자연 묘사를 시처럼 써서 인물의 정서를 풍경에 싣는다.',
  '{"devices":["공감각","묘사"],"rhythm":"긴 서정 문장"}'),
('novel',4,'이상','1930년대','한국','public_domain',
  array['자의식','의식의 흐름','띄어쓰기 실험','역설'],
  '자의식 가득한 1인칭 독백과 형식 실험으로 근대인의 분열을 드러낸다.',
  '{"pov":"1인칭 독백","devices":["역설","의식의 흐름"]}'),
('novel',5,'나도향','1920년대','한국','public_domain',
  array['낭만적 비극','인물 내면 묘사'],
  '하층민 인물의 억눌린 욕망과 비극을 감정선 중심으로 그린다.',
  '{"pov":"3인칭","tone":"비극적"}'),
('children',1,'방정환','1920년대','한국','public_domain',
  array['구연체','어린이 존중 말투','반복 구조'],
  '이야기꾼이 들려주듯 말하는 구연체로 어린이를 존중하며 이야기를 이끈다.',
  '{"ending":"해요체 구연","devices":["반복","의성어"]}'),
('essay',1,'미셸 드 몽테뉴','16세기','프랑스','public_domain',
  array['자기 탐구','일화에서 사유로','결론 유보','인용과 대화'],
  '사소한 자기 경험에서 출발해 인간 일반으로 생각을 넓히되 결론을 서두르지 않는다.',
  '{"pov":"1인칭","structure":"연상적 전개","devices":["일화","자문자답"]}'),
('essay',2,'헨리 데이비드 소로','19세기','미국','public_domain',
  array['관찰 기록','자연과 사유','선언적 문장'],
  '구체적 생활 기록과 자연 관찰을 짧은 선언적 문장으로 묶어 삶의 원칙을 끌어낸다.',
  '{"pov":"1인칭","devices":["관찰","경구"]}');
