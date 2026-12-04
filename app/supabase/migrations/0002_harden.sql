-- RLS 도우미 함수는 API에 노출되지 않는 private 스키마로 옮긴다 (정책은 OID로 참조하므로 그대로 동작)
create schema if not exists private;
grant usage on schema private to anon, authenticated;
alter function public.is_book_owner(uuid) set schema private;
alter function public.is_book_public(uuid) set schema private;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
alter function public.handle_new_user() set schema private;
