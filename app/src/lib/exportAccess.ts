// 내보내기(정식 PDF·EPUB·표지 파일 + 유페이퍼·출판사 투고) 권한.
// 판정은 DB(export_access)가 한다: 글로 Pro 구독자이거나 이 책을 단건으로 산 저자면 열린다.
// 글 쓰기·이어 쓰기·읽기는 모두 무료이므로 여기서만 결제를 묻는다.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { supabase } from './supabase';

export type ExportAccess = { pro: boolean; unlocked: boolean; allowed: boolean };

// 결제 상품이 스토어에 등록되기 전에도 화면은 진짜 가격을 보여 준다.
// 가격·상품 id는 lib/pricing.ts 한 곳에서 관리한다.
export { BOOK_EXPORT_PRICE, PRO_MONTHLY_PRICE } from './pricing';

export async function fetchExportAccess(bookId: string): Promise<ExportAccess | null> {
  const { data, error } = await supabase.rpc('export_access', { p_book_id: bookId });
  if (error || !data) return null;
  return data as ExportAccess;
}

/** 내보내기 화면으로 돌아올 때마다 권한을 다시 읽는다(결제 후 웹훅 반영). */
export function useExportAccess(bookId: string | undefined) {
  const [access, setAccess] = useState<ExportAccess | null>(null);
  const reload = useCallback(async () => {
    if (!bookId) return setAccess(null);
    setAccess(await fetchExportAccess(bookId));
  }, [bookId]);
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  return { access, reload };
}
