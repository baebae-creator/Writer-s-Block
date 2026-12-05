import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { ErrorText, Screen } from '../../components/ui';
import { oneShotBook, type OneShotResult } from '../../lib/ai';
import { useAuth } from '../../lib/auth';
import { GENRES, type GenreKey } from '../../lib/genres';
import { supabase } from '../../lib/supabase';
import { colors, fonts, radius, space, type } from '../../lib/theme';

// 수노처럼 한 화면에서 끝난다: 장르를 고르고, 한 줄(또는 여섯 문장)을 적고, 버튼 한 번.
// 버튼을 누르면 제목·표지·네 장이 한 번에 만들어지고 바로 읽기 화면으로 넘어간다.
const ONESHOT_GENRES: GenreKey[] = ['essay', 'memoir', 'novel', 'practical', 'travel', 'philosophy'];

const SAMPLES: { label: string; text: string }[] = [
  {
    label: '아버지와의 마지막 통화',
    text: `새벽 네 시, 아버지가 처음으로 내 이름을 부르지 않고 전화를 끊었다.
그날 이후로 나는 전화벨이 무섭다.
두 달 뒤에야 아버지가 많이 아팠다는 것을 알았다.
나는 아무것도 몰랐다.
지금은 먼저 전화하는 쪽이 나다.
그 습관은 아직 남아 있다.`,
  },
  {
    label: '3년째 같은 통장',
    text: `월급날마다 통장을 보며 이번 달은 다르다고 생각했다.
3년째 남는 금액은 같다.
버는 돈은 늘었는데 남는 것은 늘지 않았다.
무엇을 사지 않았는지보다 무엇을 그냥 샀는지가 컸다.
올해는 쓴 돈을 매일 적어 보기로 했다.
두 달째, 처음으로 숫자가 보인다.`,
  },
  {
    label: '이사 가던 날',
    text: `10년 산 원룸을 나오던 날, 벽에 남은 액자 자국을 한참 봤다.
집주인은 그 자국을 지우라고 했다.
나는 끝내 지우지 못했다.
그 집에는 이제 내가 없는데 자국만 남았다.`,
  },
];

const STEPS = ['문장을 읽고 있어요', '장면을 고르고 있어요', '제목과 표지를 만들고 있어요', '네 장을 다듬고 있어요'];

const shortTitle = (text: string) => {
  const clean = text.trim().replace(/\s+/g, ' ').replace(/[.!?。]+$/, '');
  if (clean.length <= 24) return clean;
  const cut = clean.slice(0, 24);
  const at = cut.lastIndexOf(' ');
  return (at > 8 ? cut.slice(0, at) : cut).trim();
};

export default function Create() {
  const { session } = useAuth();
  const [genre, setGenre] = useState<GenreKey>('essay');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setStep((s) => Math.min(STEPS.length - 1, s + 1)), 1700);
    return () => clearInterval(timer);
  }, [busy]);

  const genreNames = useMemo(
    () => ONESHOT_GENRES.map((key) => GENRES.find((g) => g.key === key) ?? { key, name: key, hint: '' }),
    [],
  );

  const make = async () => {
    if (busy) return;
    const raw = text.trim();
    if (raw.length < 5) {
      setError('한 줄이면 충분해요. 다섯 자 이상 적어 주세요.');
      return;
    }
    setError(null);
    setBusy(true);
    setStep(0);

    try {
      let current = session;
      if (!current) {
        const { data, error: signInError } = await supabase.auth.signInAnonymously();
        if (signInError || !data.session) throw new Error('지금은 시작할 수 없어요. 잠시 후 다시 시도해 주세요.');
        current = data.session;
      }

      // 책 한 권을 먼저 열고(제목은 곧 바뀐다), 서버가 제목·표지·네 장을 채운다.
      const { data: book, error: bookError } = await supabase
        .from('books')
        .insert({
          author_id: current.user.id,
          title: shortTitle(raw),
          genre,
          one_liner: raw.slice(0, 200),
          assist_level: 'draft',
        })
        .select('id')
        .single();
      if (bookError || !book) throw new Error(bookError?.message ?? '책을 열지 못했어요.');

      let result: OneShotResult | null = null;
      try {
        result = await oneShotBook(book.id, raw, genre);
      } catch {
        result = null;
      }

      // 서버가 저장하지 못했으면 앱이 마저 채운다. 그래도 작품은 나온다.
      if (!result || !result.saved || !result.chapters?.length) {
        const chapter = result?.chapters?.[0];
        await supabase.from('chapters').insert({
          book_id: book.id,
          no: 1,
          title: chapter?.title ?? '1장 · 시작',
          summary: '',
          content: chapter?.content ?? raw,
          source: 'ai_draft',
        });
        if (result?.title) await supabase.from('books').update({ title: result.title, logline: result.logline }).eq('id', book.id);
      }

      router.replace({ pathname: '/read/[id]/[no]', params: { id: book.id, no: '1' } });
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : '작품을 만들지 못했어요. 다시 한 번 눌러 주세요.');
    }
  };

  const startStepByStep = async () => {
    const raw = text.trim();
    if (raw.length < 5) {
      setError('한 줄이면 충분해요. 다섯 자 이상 적어 주세요.');
      return;
    }
    let current = session;
    if (!current) {
      const { data, error: signInError } = await supabase.auth.signInAnonymously();
      if (signInError || !data.session) {
        setError('지금은 시작할 수 없어요. 잠시 후 다시 시도해 주세요.');
        return;
      }
      current = data.session;
    }
    setError(null);
    setBusy(true);
    const { data, error: e } = await supabase
      .from('books')
      .insert({
        author_id: current.user.id,
        title: shortTitle(raw),
        genre,
        one_liner: raw.slice(0, 200),
        assist_level: 'coach',
      })
      .select('id')
      .single();
    setBusy(false);
    if (e || !data) {
      setError(e?.message ?? '책을 열지 못했어요.');
      return;
    }
    setText('');
    router.push({ pathname: '/book/[id]/style', params: { id: data.id } });
  };

  if (busy) {
    return (
      <Screen scroll={false}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingBottom: space.xxl }}>
          <ActivityIndicator color={colors.accent} size="large" />
          <Text style={[type.title, { marginTop: space.xl, textAlign: 'center' }]}>작품을 엮고 있어요…</Text>
          <Text style={[type.small, { marginTop: space.xs, marginBottom: space.xl }]}>
            표지와 네 개의 장을 함께 만들고 있어요.
          </Text>
          <View style={{ alignSelf: 'stretch' }}>
            {STEPS.map((label, i) => (
              <View key={label} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.sm }}>
                <Text style={{ width: 22, color: i <= step ? colors.accent : colors.line, fontFamily: fonts.sansMedium }}>
                  {i < step ? '✓' : i === step ? '·' : ''}
                </Text>
                <Text style={[type.body, { color: i <= step ? colors.ink : colors.muted }]}>{label}</Text>
              </View>
            ))}
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={{ marginBottom: space.lg }}>
        <Text style={type.title}>무엇을 쓸까요?</Text>
        <Text style={[type.small, { marginTop: space.xs }]}>
          프롬프트 한 줄, 또는 내 경험 여섯 문장. 버튼 한 번이면 책 한 권이 나옵니다.
        </Text>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.xs }}>
        {genreNames.map((g) => {
          const on = g.key === genre;
          return (
            <Pressable
              key={g.key}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => setGenre(g.key as GenreKey)}
              style={{
                paddingHorizontal: space.md,
                paddingVertical: space.sm,
                borderRadius: radius.pill,
                borderWidth: 1,
                borderColor: on ? colors.ink : colors.line,
                backgroundColor: on ? colors.ink : colors.white,
                marginRight: space.sm,
                marginBottom: space.sm,
              }}
            >
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: on ? colors.white : colors.ink }}>
                {g.name}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View
        style={{
          backgroundColor: colors.white,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: radius.lg,
          padding: space.lg,
          marginBottom: space.sm,
        }}
      >
        <TextInput
          value={text}
          onChangeText={(v) => {
            setText(v);
            if (error) setError(null);
          }}
          placeholder={'프롬프트 한 줄 또는 내 경험 6문장을 자유롭게 적어 주세요.\n\n예) 이사 가던 날, 벽에 남은 액자 자국을 한참 봤다.'}
          placeholderTextColor={colors.muted}
          multiline
          maxLength={800}
          textAlignVertical="top"
          style={{
            minHeight: 150,
            fontFamily: fonts.sans,
            fontSize: 15,
            lineHeight: 24,
            color: colors.ink,
          }}
        />
        <Text style={{ fontFamily: fonts.sans, fontSize: 11, color: colors.muted, textAlign: 'right' }}>
          {text.trim().length}/800
        </Text>
      </View>

      <Text style={[type.small, { marginTop: space.sm, marginBottom: space.sm }]}>이렇게 시작해 보세요</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.md }}>
        {SAMPLES.map((s) => (
          <Pressable
            key={s.label}
            accessibilityRole="button"
            onPress={() => {
              setText(s.text);
              setError(null);
            }}
            style={{
              paddingHorizontal: space.md,
              paddingVertical: space.sm,
              borderRadius: radius.pill,
              borderWidth: 1,
              borderColor: colors.line,
              backgroundColor: colors.paper,
              marginRight: space.sm,
              marginBottom: space.sm,
            }}
          >
            <Text style={{ fontFamily: fonts.sans, fontSize: 13, color: colors.ink }}>＋ {s.label}</Text>
          </Pressable>
        ))}
      </View>

      <ErrorText message={error} />

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: busy }}
        onPress={make}
        style={({ pressed }) => ({
          height: 56,
          borderRadius: radius.pill,
          backgroundColor: colors.ink,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.85 : 1,
          marginTop: space.xs,
        })}
      >
        <Text style={{ fontFamily: fonts.sansBold, fontSize: 17, color: colors.white }}>✨ 바로 작품 만들기</Text>
      </Pressable>

      <Pressable accessibilityRole="button" onPress={startStepByStep} style={{ paddingVertical: space.lg }}>
        <Text style={[type.small, { textAlign: 'center', textDecorationLine: 'underline' }]}>
          단계별로 인터뷰하며 쓰기
        </Text>
      </Pressable>
    </Screen>
  );
}
