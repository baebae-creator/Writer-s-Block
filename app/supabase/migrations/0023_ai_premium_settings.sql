-- 글맛 좋은 모델(Pro) 사용 규칙. 코드 배포 없이 여기 값만 바꿔 운영한다.
--   ai_premium_mode: 'all'(출시 전 시험: 모두) | 'subscribers'(출시 후: 구독자만) | 'off'
--   한 사람이 한 달에 Pro로 쓸 수 있는 양: 장 쓰기 30번, 문단 도구 100번. 넘으면 가벼운 모델로 이어 쓴다.
insert into public.app_settings (key, value) values
  ('ai_premium_mode', '"all"'),
  ('ai_premium_monthly_chapters', '30'),
  ('ai_premium_monthly_paragraphs', '100')
on conflict (key) do nothing;
