import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { BOOK_EXPORT_PRICE } from '../lib/exportAccess';
import { exportBook, isExportLocked, type ExportResult } from '../lib/exportFiles';
import { colors, fonts, space, type } from '../lib/theme';
import { Button, Card, ErrorText } from './ui';

const LABEL = { pdf: 'PDF (전자책)', epub: 'EPUB (전자책 서점용)', cover: '표지 이미지 (PNG)' } as const;

// 책 파일 받기: 출판 MCP 엔진으로 표지·PDF·EPUB을 만든다. 링크는 1시간 동안 유효하다.
// 표지·차례·판형은 누구나 미리 보고 준비할 수 있고, 'PDF · EPUB 만들기'를 누를 때만
// 이 책의 정식 패키지(3,900원)나 글로 Pro가 있는지 확인한다.
export function ExportPanel({
  bookId,
  onExported,
  onLocked,
  variant = 'primary',
  unlocked = true,
  testMode = false,
}: {
  bookId: string;
  onExported?: (res: ExportResult) => void;
  onLocked?: () => void;
  variant?: 'primary' | 'secondary';
  unlocked?: boolean;
  /** 개발용: 결제 없이 연 경우(앱이 권한 확인을 건너뛴다). */
  testMode?: boolean;
}) {
  const [res, setRes] = useState<ExportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (!unlocked) {
      onLocked?.();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await exportBook(bookId, { skipAccessCheck: testMode });
      setRes(result);
      onExported?.(result);
    } catch (e) {
      // 화면을 연 사이 권한이 닫혔으면(다른 기기 등) 결제 안내로 보낸다.
      if (isExportLocked(e)) {
        onLocked?.();
        return;
      }
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={type.label}>파일로 받기</Text>
        <Text
          style={{
            fontFamily: fonts.sansBold,
            fontSize: 11,
            color: unlocked ? colors.muted : colors.accent,
          }}
        >
          {unlocked ? '정식 패키지 열림' : `정식 패키지 ${BOOK_EXPORT_PRICE}`}
        </Text>
      </View>
      <Text style={[type.small, { marginTop: space.xs, marginBottom: space.md }]}>
        {unlocked
          ? '표지·차례가 들어간 PDF와 EPUB을 만듭니다.'
          : `표지·차례·판형은 그대로 미리 보세요. 파일 만들기와 투고는 이 책 패키지(${BOOK_EXPORT_PRICE})나 글로 Pro에서 열립니다.`}
      </Text>
      {res ? (
        <View>
          {(Object.keys(LABEL) as (keyof typeof LABEL)[]).map((k) =>
            res.files[k] ? (
              <Button
                key={k}
                variant="secondary"
                label={`${LABEL[k]}${res.files[k]?.pages ? ` · ${res.files[k]?.pages}쪽` : ''} 열기`}
                onPress={() => WebBrowser.openBrowserAsync(res.files[k]!.url)}
                style={{ marginBottom: space.sm }}
              />
            ) : null,
          )}
          <Text style={type.small}>링크는 1시간 동안 열립니다.</Text>
        </View>
      ) : null}
      {busy ? (
        <Text style={[type.small, { marginBottom: space.sm }]}>
          표지·PDF·EPUB을 만들고 있습니다. 서버가 절전 상태였다면 30~50초 정도 걸릴 수 있습니다.
        </Text>
      ) : null}
      <ErrorText message={error} />
      <Button
        variant={variant}
        label={res ? '다시 만들기' : 'PDF · EPUB 만들기'}
        onPress={run}
        loading={busy}
        style={{ marginTop: space.sm }}
      />
    </Card>
  );
}
