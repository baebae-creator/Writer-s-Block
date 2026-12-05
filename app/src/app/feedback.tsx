import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { Button, Card, Chip, ErrorText, Field, Screen, Title } from '../components/ui';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { space, type } from '../lib/theme';

const KINDS = [
  ['bug', '오류'],
  ['idea', '제안'],
  ['question', '질문'],
  ['praise', '좋았던 점'],
] as const;

// 의견 보내기: 앱 버전·기기 정보가 함께 저장되어 오류를 재현하기 쉽다.
export default function Feedback() {
  const { session } = useAuth();
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('bug');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    if (!session) return;
    if (message.trim().length < 2) return setError('내용을 적어 주세요.');
    setBusy(true);
    setError(null);
    const version = Constants.expoConfig?.version ?? '';
    const { error: e } = await supabase.from('feedback').insert({
      user_id: session.user.id,
      kind,
      message: message.trim().slice(0, 2000),
      app_version: version,
      device: `${Platform.OS} ${String(Platform.Version)}`,
    });
    setBusy(false);
    if (e) return setError('보내지 못했습니다. 잠시 후 다시 시도해 주세요.');
    setDone(true);
  };

  if (done) {
    return (
      <Screen>
        <Title sub="꼼꼼히 읽고 반영하겠습니다">고맙습니다</Title>
        <Button label="돌아가기" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title sub="불편한 점, 바라는 점 무엇이든">의견 보내기</Title>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.sm }}>
        {KINDS.map(([k, name]) => (
          <Chip key={k} label={name} selected={kind === k} onPress={() => setKind(k)} />
        ))}
      </View>
      <Field
        value={message}
        onChangeText={setMessage}
        multiline
        maxLength={2000}
        placeholder={kind === 'bug' ? '어느 화면에서, 무엇을 눌렀을 때, 어떻게 됐나요?' : '자유롭게 적어 주세요'}
      />
      <Card>
        <Text style={type.small}>앱 버전과 기기 종류가 함께 전송됩니다. 다른 개인정보는 보내지 않습니다.</Text>
      </Card>
      <ErrorText message={error} />
      <Button label="보내기" onPress={send} loading={busy} />
    </Screen>
  );
}
