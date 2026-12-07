import * as ImagePicker from 'expo-image-picker';
import { supabase } from './supabase';

// 표지 사진: 저자가 고른 사진 한 장을 covers 버킷(본인 폴더)에 올리고 books.cover_url에 주소를 남긴다.
// - 안드로이드 사진 선택기를 쓰므로 '모든 사진 접근' 권한이 필요 없다(고른 한 장만 앱에 넘어온다).
// - 파일 이름에 시각을 붙여 바꿀 때마다 새 주소가 된다(옛 사진이 캐시로 남아 보이지 않게).
// - 공개된 책이면 서재 독자도 표지 사진을 본다. 비공개 책도 주소를 아는 사람만 볼 수 있다.

const decode = (b64: string): Uint8Array => {
  const bin = globalThis.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

export type PhotoResult = { url: string } | { error: string } | null;

/** 사진을 고르고 올린다. 사용자가 취소하면 null. */
export async function pickCoverPhoto(bookId: string, aspect: [number, number] = [4, 5]): Promise<PhotoResult> {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect,
    quality: 0.7,
    base64: true,
  });
  if (picked.canceled || !picked.assets?.[0]?.base64) return null;
  const asset = picked.assets[0];
  if ((asset.fileSize ?? 0) > 8 * 1024 * 1024) return { error: '사진이 너무 커요(8MB 이하로 골라 주세요).' };

  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) return { error: '로그인이 필요해요.' };
  const path = `${uid}/${bookId}/photo-${Date.now()}.jpg`;
  const { error: upError } = await supabase.storage
    .from('covers')
    .upload(path, decode(asset.base64!), { contentType: 'image/jpeg', upsert: true });
  if (upError) return { error: `사진을 올리지 못했어요: ${upError.message}` };

  const url = supabase.storage.from('covers').getPublicUrl(path).data.publicUrl;
  const { error } = await supabase.from('books').update({ cover_url: url }).eq('id', bookId);
  if (error) return { error: '사진 주소를 저장하지 못했어요.' };
  return { url };
}

/** 표지에서 사진을 뺀다(파일은 남지만 표지에는 더 쓰지 않는다). */
export async function removeCoverPhoto(bookId: string): Promise<boolean> {
  const { error } = await supabase.from('books').update({ cover_url: null }).eq('id', bookId);
  return !error;
}
