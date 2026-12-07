-- 표지 사진(covers 버킷): 사진 파일만, 한 장 10MB까지. 앱은 저자 본인 폴더(<사용자 id>/<책 id>/)에만 올린다(0001 정책).
update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['image/jpeg','image/png','image/webp'] where id = 'covers';
