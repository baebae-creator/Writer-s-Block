import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { exportBook, type ExportResult } from '../lib/exportFiles';
import { space, type } from '../lib/theme';
import { Button, Card, ErrorText } from './ui';

const LABEL = { pdf: 'PDF (전자책)', epub: 'EPUB (전자책 서점용)', cover: '표지 이미지 (PNG)' } as const;

// 책 파일 받기: 출판 MCP 엔진으로 표지·PDF·EPUB을 만든다. 링크는 1시간 동안 유효하다.
// 만든 결과는 바깥(투고 화면)에도 알려 준다 — 투고 메일 본문에 PDF 링크를 넣기 위해서다.
export function ExportPanel({
  bookId,
  onExported,
  variant = 'primary',
}: {
  bookId: string;
  onExported?: (res: ExportResult) => void;
  variant?: 'primary' | 'secondary';
}) {
  const [res, setRes] = useState<ExportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await exportBook(bookId);
      setRes(result);
      onExported?.(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Text style={type.label}>파일로 받기</Text>
      <Text style={[type.small, { marginTop: space.xs, marginBottom: space.md }]}>
        표지·차례가 들어간 PDF와 EPUB을 만듭니다.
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
