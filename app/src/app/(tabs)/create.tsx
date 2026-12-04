import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Chip, ErrorText, Field, Screen, Title } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { GENRES, type GenreKey } from '../../lib/genres';
import { supabase } from '../../lib/supabase';
import { space, type } from '../../lib/theme';

// 수노처럼 '한 줄'로 시작한다. 장르를 고르고 경험을 한 문장으로 적으면 책이 만들어진다.
export default function Create() {
  const { session } = useAuth();
  const [genre, setGenre] = useState<GenreKey>('essay');
  const [oneLiner, setOneLiner] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picked = GENRES.find((g) => g.key === genre);

  const start = async () => {
    if (oneLiner.trim().length < 5) {
      setError('경험을 한 문장으로 적어 주세요. (5자 이상)');
      return;
    }
    if (!session) return;
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase
      .from('books')
      .insert({
        author_id: session.user.id,
        title: oneLiner.trim().slice(0, 40),
        genre,
        one_liner: oneLiner.trim(),
        assist_level: 'coach', // 기본은 코치: AI가 대신 쓰지 않는다
      })
      .select('id')
      .single();
    setBusy(false);
    if (e) {
      setError(e.message);
      return;
    }
    setOneLiner('');
    router.push({ pathname: '/book/[id]/style', params: { id: data.id } });
  };

  return (
    <Screen>
      <Title sub="당신이 쓰고, AI는 당신의 문체에 맞춰 돕습니다">한 줄로 시작</Title>

      <Text style={[type.label, { marginBottom: space.sm }]}>어떤 책인가요?</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {GENRES.map((g) => (
          <Chip key={g.key} label={g.name} selected={g.key === genre} onPress={() => setGenre(g.key)} />
        ))}
      </View>
      {picked ? <Text style={[type.small, { marginBottom: space.lg }]}>{picked.hint}</Text> : null}

      <Field
        label="잊지 못하는 경험 한 줄"
        value={oneLiner}
        onChangeText={setOneLiner}
        placeholder="예) 파병지에서 처음 맞은 새해 아침, 아무도 말을 하지 않았다"
        multiline
        maxLength={200}
      />
      <ErrorText message={error} />
      <Button label="이 경험으로 책 시작하기" onPress={start} loading={busy} />
      <Text style={[type.small, { marginTop: space.md }]}>
        다음 단계에서 문체를 정하고, 인터뷰로 이야기를 끄집어냅니다.
      </Text>
    </Screen>
  );
}
