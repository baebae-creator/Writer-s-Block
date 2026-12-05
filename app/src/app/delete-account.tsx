import { useState } from 'react';
import { Text } from 'react-native';
import { Button, Card, ErrorText, Field, Screen, Title } from '../components/ui';
import { manageSubscription } from '../lib/purchases';
import { supabase } from '../lib/supabase';
import { colors, space, type } from '../lib/theme';

// 계정 삭제(스토어 필수). 쓴 책·인터뷰·소재 카드·리뷰·읽기 기록·파일이 모두 지워지고 되돌릴 수 없다.
export default function DeleteAccount() {
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.functions.invoke('delete-account', { body: { confirm: confirm.trim() } });
    if (e || data?.error) {
      setBusy(false);
      return setError(data?.error ?? '삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    }
    await supabase.auth.signOut(); // 로그인 화면으로 돌아간다
  };

  return (
    <Screen>
      <Title sub="되돌릴 수 없습니다">계정 삭제</Title>
      <Card>
        <Text style={type.body}>계정을 삭제하면 아래 정보가 바로 지워집니다.</Text>
        <Text style={[type.small, { marginTop: space.sm }]}>
          · 내가 쓴 책(공개한 책 포함), 장 원고와 이전 버전{'\n'}· 인터뷰 답변, 소재 카드, 문체 프롬프트{'\n'}· 리뷰, 읽기 기록, 무료 체험 기록{'\n'}· 만든 PDF·EPUB·표지 파일{'\n'}· AI 도움 기록
        </Text>
      </Card>
      <Card style={{ backgroundColor: colors.tint, borderColor: colors.tint }}>
        <Text style={type.label}>구독 중이라면 먼저 해지하세요</Text>
        <Text style={[type.small, { marginTop: space.xs }]}>
          결제는 앱스토어·구글플레이 계정에 있어서, 앱 계정을 지워도 스토어에서 해지하지 않으면 청구가 계속됩니다.
        </Text>
        <Button variant="secondary" label="구독 관리 열기" onPress={manageSubscription} style={{ marginTop: space.md }} />
      </Card>
      <Field label="확인을 위해 ‘삭제’라고 입력하세요" value={confirm} onChangeText={setConfirm} autoCapitalize="none" />
      <ErrorText message={error} />
      <Button label="계정 영구 삭제" onPress={remove} loading={busy} disabled={confirm.trim() !== '삭제'} />
    </Screen>
  );
}
