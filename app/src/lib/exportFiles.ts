// 출판 MCP 서버의 /api/export 호출: 로그인 토큰을 보내면 서버가 표지·PDF·EPUB을 만들어
// 저자 전용 저장소(exports)에 올리고 1시간짜리 다운로드 링크를 돌려준다.
import { supabase } from './supabase';

export const EXPORT_URL = process.env.EXPO_PUBLIC_EXPORT_URL?.replace(/\/$/, '') ?? '';

export type ExportFile = { url: string; name: string; pages?: number };
export type ExportResult = { files: Partial<Record<'pdf' | 'epub' | 'cover', ExportFile>>; expires_in: number };

export async function exportBook(bookId: string, formats = ['pdf', 'epub', 'cover']): Promise<ExportResult> {
  if (!EXPORT_URL) throw new Error('출판 서버 주소(EXPO_PUBLIC_EXPORT_URL)가 아직 설정되지 않았습니다.');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('로그인이 필요합니다.');
  const res = await fetch(`${EXPORT_URL}/api/export`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ book_id: bookId, formats, trim: 'ebook' }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // 무료 서버는 잠들어 있다가 깨어나는 데 30초쯤 걸릴 수 있다
    throw new Error(body.error ?? `출판 서버 응답 오류(${res.status}). 잠시 후 다시 시도해 주세요.`);
  }
  return body as ExportResult;
}
