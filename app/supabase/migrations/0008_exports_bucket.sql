-- 책 파일(PDF·EPUB·표지 PNG) 보관함: 비공개. 저자 본인 폴더(<사용자 id>/...)만 읽고 쓸 수 있다.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exports', 'exports', false, 52428800, array['application/pdf', 'application/epub+zip', 'image/png'])
on conflict (id) do nothing;

create policy "exports: 본인 폴더 읽기" on storage.objects for select to authenticated
  using (bucket_id = 'exports' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "exports: 본인 폴더 올리기" on storage.objects for insert to authenticated
  with check (bucket_id = 'exports' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "exports: 본인 폴더 덮어쓰기" on storage.objects for update to authenticated
  using (bucket_id = 'exports' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'exports' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "exports: 본인 폴더 지우기" on storage.objects for delete to authenticated
  using (bucket_id = 'exports' and (storage.foldername(name))[1] = (select auth.uid())::text);
