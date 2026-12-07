// 출판 MCP 서버의 /api/export 호출: 로그인 토큰을 보내면 서버가 표지·PDF·EPUB을 만들어
// 저자 전용 저장소(exports)에 올리고 1시간짜리 다운로드 링크를 돌려준다.
//
// 내보내기는 유료(이 책만 3,900원 또는 글로 Pro)라서, 부르기 전에 DB(export_access)로 권한을 확인한다.
// 파일을 만드는 쪽(cloud_export.py)은 그대로 두고, 앱이 권한을 확인한 뒤에만 부른다.
import { BOOK_EXPORT_PRICE, fetchExportAccess } from './exportAccess';
import { supabase } from './supabase';

export const EXPORT_URL = process.env.EXPO_PUBLIC_EXPORT_URL?.replace(/\/$/, '') ?? '';

export type ExportFile = { url: string; name: string; pages?: number };
export type ExportResult = { files: Partial<Record<'pdf' | 'epub' | 'cover', ExportFile>>; expires_in: number };

/** 아직 내보내기 권한이 없을 때. 화면은 이 오류를 받으면 결제 안내를 띄운다. */
export class ExportLockedError extends Error {
  readonly code = 'export_locked';
  constructor() {
    super(`내보내기는 정식 출판 패키지(${BOOK_EXPORT_PRICE}) 또는 글로 Pro에서 열립니다.`);
  }
}

export const isExportLocked = (e: unknown): boolean =>
  !!e && typeof e === 'object' && (e as { code?: string }).code === 'export_locked';

export async function exportBook(
  bookId: string,
  opts: { skipAccessCheck?: boolean; formats?: string[] } = {},
): Promise<ExportResult> {
  if (!EXPORT_URL) throw new Error('출판 서버 주소(EXPO_PUBLIC_EXPORT_URL)가 아직 설정되지 않았습니다.');
  if (!opts.skipAccessCheck) {
    const access = await fetchExportAccess(bookId);
    // 확인 자체가 실패(null)하면 서버(출판 MCP)의 저자 검증에 맡긴다 — 네트워크 때문에 막지 않는다.
    if (access && !access.allowed) throw new ExportLockedError();
  }
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('로그인이 필요합니다.');
  const res = await fetch(`${EXPORT_URL}/api/export`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ book_id: bookId, formats: opts.formats ?? ['pdf', 'epub', 'cover'], trim: 'ebook' }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // 무료 서버는 잠들어 있다가 깨어나는 데 30초쯤 걸릴 수 있다
    throw new Error(body.error ?? `출판 서버 응답 오류(${res.status}). 잠시 후 다시 시도해 주세요.`);
  }
  return body as ExportResult;
}
