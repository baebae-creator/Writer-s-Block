-- 책 디자인 테마 12종(앱 src/lib/bookThemes.ts · 출판 MCP themes.py와 같은 키).
-- 표지·목차·장 시작 쪽이 한 세트로 움직인다. 예전 5가지 표지 스타일도 그대로 허용한다.
alter table public.books drop constraint books_cover_style_check;
alter table public.books add constraint books_cover_style_check check (cover_style = any (array[
  'minimal','classic','bold','poetry','gradient','photo',
  'line_art','white_type','lit_space','series_frame','painterly','letter',
  'type_bold','number','grid_check','noir','photo_year','round_kids'
]::text[]));
