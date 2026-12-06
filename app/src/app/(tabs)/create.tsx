import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from 'react-native';
import ContinueSheet from '../../components/ContinueSheet';
import { ErrorText, Screen } from '../../components/ui';
import { planToc, writeNewBook, type WriteProgress } from '../../lib/ai';
import { useAuth } from '../../lib/auth';
import { countObject, countPhrase, lengthGroups, lengthSummary, type LengthKey } from '../../lib/lengths';
import { GENRES, type GenreKey } from '../../lib/genres';
import { composeStylePrompt, stylePresetsFor } from '../../lib/stylePresets';
import { supabase } from '../../lib/supabase';
import { colors, fonts, radius, space, type } from '../../lib/theme';

// 순서가 중요하다:
// 1) 작품 종류(장르) → 2) 문체 조합(칩) + 스타일 프롬프트 → 3) 분량 → 4) 내 글 → 생성.
// 문체를 먼저 정하고 나서 내 글을 넣어야, 글을 넣는 순간 이미 '어떤 작품'이 될지 정해져 있다.
// 8개 장르를 4열 × 2줄로 딱 맞춘다. 모든 단추의 폭·높이가 같아야 지저분해 보이지 않는다.
const ONESHOT_GENRES: GenreKey[] = ['essay', 'memoir', 'novel', 'poetry', 'practical', 'travel', 'philosophy', 'lyrics'];
const GENRE_COLUMNS = 4;
const GENRE_GAP = 8;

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
  {
    label: '새벽 두 시 막차 (가사)',
    text: `새벽 두 시 막차가 나를 두고 떠나
빈 승강장에 남은 건 내 그림자 하나
괜찮다고 말해도 목소린 떨려
집으로 가는 길이 왜 이렇게 멀어`,
  },
  {
    label: '겨울 창가 (시)',
    text: `창문에 서리가 앉는다
손끝으로 한 줄을 긋는다
그 너머로 아버지의 밭이 보인다
눈은 내리지 않고
나는 그 자리에 오래 서 있다`,
  },
];

// 단계 라벨: 작은 테라코타 번호 + 또렷한 제목 + 보조 설명(매거진 지면의 소제목처럼)
function StepLabel({ no, title, hint }: { no: string; title: string; hint?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', marginTop: space.sm, marginBottom: space.sm }}>
      <Text style={{ fontFamily: fonts.sansBold, fontSize: 11, letterSpacing: 1.8, color: colors.accent, marginRight: space.sm }}>
        {no}
      </Text>
      <Text style={[type.label, { fontFamily: fonts.sansBold }]}>{title}</Text>
      {hint ? <Text style={[type.small, { marginLeft: space.sm, flexShrink: 1 }]}>{hint}</Text> : null}
    </View>
  );
}

const shortTitle = (text: string) => {
  const clean = text.trim().replace(/\s+/g, ' ').replace(/[.!?。]+$/, '');
  if (clean.length <= 24) return clean;
  const cut = clean.slice(0, 24);
  const at = cut.lastIndexOf(' ');
  return (at > 8 ? cut.slice(0, at) : cut).trim();
};

type ShelfBook = { id: string; title: string; genre: string; toc: { no: number }[] };

export default function Create() {
  const { session } = useAuth();
  const [mode, setMode] = useState<'new' | 'continue'>('new');
  const [genre, setGenre] = useState<GenreKey>('essay');
  const [groupKey, setGroupKey] = useState<LengthKey>('mid');
  const [count, setCount] = useState(4);
  const [styleText, setStyleText] = useState('');
  const [picks, setPicks] = useState<string[]>([]);
  const [planFirst, setPlanFirst] = useState(true);
  const [busyKind, setBusyKind] = useState<'write' | 'toc'>('write');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<WriteProgress | null>(null);

  // 이어 쓰기: 내 책장에서 작품 고르기
  const [books, setBooks] = useState<ShelfBook[] | null>(null);
  const [booksError, setBooksError] = useState<string | null>(null);
  const [sheetBook, setSheetBook] = useState<ShelfBook | null>(null);

  const lyrics = genre === 'lyrics';
  const poetry = genre === 'poetry';
  const groups = lengthGroups(genre);
  const group = groups.find((g) => g.key === groupKey) ?? groups[0];
  // 장르마다 부르는 단위가 다르다: 가사는 파트, 시는 편, 나머지는 장.
  const countPhraseText = countPhrase(genre, count);
  const countObjectText = countObject(genre, count);
  const sampleList = lyrics ? [SAMPLES[3], ...SAMPLES.slice(0, 2)] : poetry ? [SAMPLES[4], ...SAMPLES.slice(0, 2)] : SAMPLES;
  const presets = useMemo(() => stylePresetsFor(genre), [genre]);
  const pickedTexts = useMemo(
    () => picks.map((key) => presets.find((p) => p.key === key)?.text ?? '').filter(Boolean),
    [picks, presets],
  );
  const stylePrompt = composeStylePrompt(pickedTexts, styleText);
  // 긴 글(4장 이상)은 목차부터 짜고 1장씩 쓰는 것이 기본이다. 1~2장은 그냥 한 번에 쓴다.
  const longEnough = count >= 4;
  const willPlanToc = longEnough && planFirst;

  const togglePick = (key: string) =>
    setPicks((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  const steps = useMemo(
    () => ['문장을 읽고 있어요', '장면을 고르고 있어요', '제목과 표지를 만들고 있어요', `${countObjectText} 다듬고 있어요`],
    [countObjectText],
  );

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setStep((s) => Math.min(steps.length - 1, s + 1)), 1700);
    return () => clearInterval(timer);
  }, [busy, steps.length]);

  // 가사는 '길게(20파트)'가 없다. 장르를 바꿔 지금 고른 묶음이 사라지면 중간으로 옮긴다.
  useEffect(() => {
    const available = lengthGroups(genre);
    // 장르를 바꾸면 문체 칩 목록이 달라진다. 다른 장르의 칩은 지운다.
    setPicks((prev) => prev.filter((key) => stylePresetsFor(genre).some((p) => p.key === key)));
    if (!available.some((g) => g.key === groupKey)) {
      setGroupKey('mid');
      setCount(4);
    } else {
      const g = available.find((x) => x.key === groupKey);
      if (g && !g.counts.includes(count)) setCount(g.counts[0]);
    }
  }, [genre]); // eslint-disable-line react-hooks/exhaustive-deps

  const genreNames = useMemo(() => ONESHOT_GENRES.map((key) => GENRES.find((g) => g.key === key) ?? { key, name: key, hint: '' }), []);
  const genreRows = useMemo(() => {
    const rows: typeof genreNames[] = [];
    for (let i = 0; i < genreNames.length; i += GENRE_COLUMNS) rows.push(genreNames.slice(i, i + GENRE_COLUMNS));
    return rows;
  }, [genreNames]);
  const genreHint = GENRES.find((g) => g.key === genre)?.hint ?? '';

  const ensureSession = async () => {
    if (session) return session;
    const { data, error: signInError } = await supabase.auth.signInAnonymously();
    if (signInError || !data.session) throw new Error('지금은 시작할 수 없어요. 잠시 후 다시 시도해 주세요.');
    return data.session;
  };

  const loadShelf = async () => {
    setBooksError(null);
    try {
      const current = await ensureSession();
      const { data, error: e } = await supabase
        .from('books')
        .select('id,title,genre,toc')
        .eq('author_id', current.user.id)
        .order('updated_at', { ascending: false })
        .limit(30);
      if (e) throw new Error(e.message);
      setBooks((data ?? []) as ShelfBook[]);
    } catch (e) {
      setBooks([]);
      setBooksError(e instanceof Error ? e.message : '책장을 불러오지 못했어요.');
    }
  };

  useEffect(() => {
    if (mode === 'continue' && books === null) loadShelf();
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickGroup = (key: LengthKey) => {
    const g = groups.find((x) => x.key === key);
    if (!g) return;
    setGroupKey(key);
    if (!g.counts.includes(count)) setCount(g.counts[0]);
  };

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
    setBusyKind(willPlanToc ? 'toc' : 'write');
    setProgress({ written: 0, total: count, writing: [1, Math.min(count, 4)] });

    try {
      const current = await ensureSession();

      // 작품을 먼저 열고(제목은 곧 바뀐다), 서버가 제목·표지·장들을 채운다.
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
      if (bookError || !book) throw new Error(bookError?.message ?? '작품을 열지 못했어요.');

      // 목차 먼저: 본문을 한꺼번에 쓰지 않고, 제목·줄거리만 받아 목차 화면으로 넘긴다.
      // 거기서 고치고, 순서를 바꾸고, '1장씩' 쓰면 된다.
      if (willPlanToc) {
        const plan = await planToc(book.id, raw, genre, {
          chapterCount: count,
          stylePrompt,
        }).catch(() => null);
        setBusy(false);
        if (plan && plan.chapters.length) {
          router.replace({ pathname: '/book/[id]/toc', params: { id: book.id } });
        } else {
          // 목차를 받지 못해도 책은 열려 있다. 목차 화면에서 직접 짜거나 AI에게 다시 맡긴다.
          Alert.alert(
            '목차를 짜지 못했어요',
            '작품은 열어 두었어요. 목차 화면에서 다시 짜거나 직접 적을 수 있어요.',
          );
          router.replace({ pathname: '/book/[id]/toc', params: { id: book.id } });
        }
        return;
      }

      let result = null as Awaited<ReturnType<typeof writeNewBook>> | null;
      try {
        result = await writeNewBook(book.id, raw, genre, {
          count,
          stylePrompt,
          onProgress: setProgress,
        });
      } catch {
        result = null;
      }

      // 서버가 한 장도 저장하지 못했으면 앱이 마저 채운다. 그래도 작품은 열린다.
      if (!result || !result.chapters.length) {
        const chapter = result?.chapters?.[0];
        await supabase.from('chapters').insert({
          book_id: book.id,
          no: 1,
          title: chapter?.title ?? `1${lyrics ? '파트' : poetry ? '편' : '장'}`,
          summary: '',
          content: chapter?.content ?? raw,
          source: 'ai_draft',
        });
        if (result?.title) await supabase.from('books').update({ title: result.title, logline: result.logline }).eq('id', book.id);
        Alert.alert('작품을 열었어요', result?.notice ?? 'AI가 지금 응답하지 않아 적어 주신 문장으로 첫 장을 만들었어요.');
      } else if (result.written < count) {
        Alert.alert(
          `${result.written}${lyrics ? '파트' : poetry ? '편' : '장'}까지 썼어요`,
          result.notice ?? '잠시 후 이어 쓰기로 남은 장을 마저 쓸 수 있어요.',
        );
      }

      setStyleText('');
      setPicks([]);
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
    let current;
    try {
      current = await ensureSession();
    } catch (e) {
      setError(e instanceof Error ? e.message : '지금은 시작할 수 없어요.');
      return;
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

  const unit = lyrics ? '파트' : poetry ? '편' : '장';

  if (busy) {
    const done = progress?.written ?? 0;
    const pct = count ? Math.min(100, Math.round((done / count) * 100)) : 0;
    return (
      <Screen scroll={false}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingBottom: space.xxl }}>
          <ActivityIndicator color={colors.accent} size="large" />
          <Text style={[type.title, { marginTop: space.xl, textAlign: 'center' }]}>
            {busyKind === 'toc'
              ? '목차를 짜고 있어요…'
              : lyrics
                ? '가사를 쓰고 있어요…'
                : '작품을 엮고 있어요…'}
          </Text>
          <Text style={[type.small, { marginTop: space.xs, marginBottom: space.lg, textAlign: 'center' }]}>
            {busyKind === 'toc'
              ? `${GENRES.find((g) => g.key === genre)?.name ?? ''} ${count}${unit} · 제목과 장별 줄거리만 먼저 잡습니다. 본문은 목차를 고친 뒤 1장씩 씁니다.`
              : `${count}${unit} 가운데 ${done}${unit}을 썼어요 · ${group.label} 분량, ${GENRES.find((g) => g.key === genre)?.name ?? ''}.`}
          </Text>
          <View style={{ alignSelf: 'stretch', marginBottom: space.lg }}>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.line, overflow: 'hidden' }}>
              <View style={{ width: `${pct}%`, height: 6, backgroundColor: colors.accent }} />
            </View>
            <Text style={[type.small, { marginTop: space.sm, textAlign: 'center' }]}>
              {progress?.writing ? `${progress.writing[0]}~${progress.writing[1]}${unit} 쓰는 중…` : '마무리하고 있어요…'}
            </Text>
          </View>
          <View style={{ alignSelf: 'stretch' }}>
            {busyKind === 'write'
              ? steps.map((label, i) => (
                  <View key={label} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.sm }}>
                    <Text style={{ width: 22, color: i <= step ? colors.accent : colors.line, fontFamily: fonts.sansMedium }}>
                      {i < step ? '✓' : i === step ? '·' : ''}
                    </Text>
                    <Text style={[type.body, { color: i <= step ? colors.ink : colors.muted }]}>{label}</Text>
                  </View>
                ))
              : null}
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={{ marginBottom: space.lg }}>
        <Text style={[type.brand, { marginBottom: space.sm }]}>GLOW · 글로</Text>
        <Text style={type.title}>{mode === 'new' ? '무엇을 쓸까요?' : '어떤 작품을 이어 쓸까요?'}</Text>
        <View style={{ height: 1, backgroundColor: colors.line, marginTop: space.md, marginBottom: space.sm }} />
        <Text style={[type.small]}>
          {mode === 'new'
            ? '종류와 문체를 먼저 정하고, 분량과 내 글을 적으면 됩니다. 긴 글은 목차부터 짜고 1장씩 씁니다.'
            : '이미 쓴 작품의 말투·시점·흐름을 그대로 이어서 새 장을 붙입니다.'}
        </Text>
      </View>

      {/* 새 작품 / 이어 쓰기 */}
      <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.md }}>
        {([
          { key: 'new', label: '✨ 새 작품' },
          { key: 'continue', label: '✍️ 이어 쓰기' },
        ] as const).map((m) => {
          const on = m.key === mode;
          return (
            <Pressable
              key={m.key}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => setMode(m.key)}
              style={{
                flex: 1,
                height: 44,
                borderRadius: radius.pill,
                borderWidth: 1,
                borderColor: on ? colors.ink : colors.line,
                backgroundColor: on ? colors.ink : colors.white,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, color: on ? colors.white : colors.ink }}>{m.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {mode === 'continue' ? (
        <View>
          <StepLabel no="01" title="내 작품" hint="이어 쓸 작품을 고르면 분량과 방향을 정합니다" />
          {books === null ? (
            <View style={{ paddingVertical: space.xl, alignItems: 'center' }}>
              <ActivityIndicator color={colors.accent} />
            </View>
          ) : books.length === 0 ? (
            <View>
              <Text style={[type.small, { marginBottom: space.md }]}>
                {booksError ?? '아직 내 작품이 없어요. 새 작품을 먼저 만들어 주세요.'}
              </Text>
              <Pressable accessibilityRole="button" onPress={loadShelf} style={{ paddingVertical: space.sm }}>
                <Text style={[type.small, { textDecorationLine: 'underline', textAlign: 'center' }]}>다시 불러오기</Text>
              </Pressable>
            </View>
          ) : (
            books.map((b) => {
              const n = b.toc?.length ?? 0;
              const g = GENRES.find((x) => x.key === b.genre);
              return (
                <Pressable
                  key={b.id}
                  accessibilityRole="button"
                  onPress={() => setSheetBook(b)}
                  style={({ pressed }) => ({
                    backgroundColor: colors.white,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: radius.md,
                    paddingHorizontal: space.md,
                    paddingVertical: space.md,
                    marginBottom: space.sm,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Text style={[type.label, { fontFamily: fonts.sansBold }]} numberOfLines={2}>
                    {b.title}
                  </Text>
                  <Text style={[type.small, { marginTop: 2 }]}>
                    {g?.name ?? '작품'} · {n}{b.genre === 'lyrics' ? '파트' : b.genre === 'poetry' ? '편' : '장'} · ✍️ 이어 쓰기
                  </Text>
                </Pressable>
              );
            })
          )}
        </View>
      ) : (
        <>
          {/* 1) 작품 종류 — 4열 × 2줄, 모든 칸의 폭·높이가 같다 */}
          <StepLabel no="01" title="작품 종류" />
          <View style={{ marginBottom: space.xs }}>
            {genreRows.map((row, rowIndex) => (
              <View
                key={`row-${rowIndex}`}
                style={{ flexDirection: 'row', gap: GENRE_GAP, marginBottom: rowIndex === genreRows.length - 1 ? 0 : GENRE_GAP }}
              >
                {row.map((g) => {
                  const on = g.key === genre;
                  return (
                    <Pressable
                      key={g.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => setGenre(g.key as GenreKey)}
                      style={{
                        flex: 1,
                        height: 46,
                        borderRadius: 14,
                        borderWidth: 1,
                        borderColor: on ? colors.ink : colors.line,
                        backgroundColor: on ? colors.ink : colors.white,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        numberOfLines={1}
                        style={{ fontFamily: fonts.sansMedium, fontSize: 14, color: on ? colors.white : colors.ink }}
                      >
                        {g.name}
                      </Text>
                    </Pressable>
                  );
                })}
                {/* 마지막 줄이 덜 찼을 때도 칸 폭이 같도록 빈 칸을 채운다. */}
                {Array.from({ length: GENRE_COLUMNS - row.length }, (_, i) => (
                  <View key={`spacer-${rowIndex}-${i}`} style={{ flex: 1, height: 46 }} />
                ))}
              </View>
            ))}
          </View>
          <Text style={[type.small, { marginTop: space.sm, marginBottom: space.md }]}>{genreHint}</Text>

          {/* 2) 문체 조합 — 칩을 겹쳐 고르고, 아래 칸에 직접 지시를 더한다(글이 아니라 문체가 먼저다) */}
          <StepLabel no="02" title="문체 조합" hint="여러 개를 눌러 겹칠 수 있어요" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.sm }}>
            {presets.map((p) => {
              const on = picks.includes(p.key);
              return (
                <Pressable
                  key={p.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => togglePick(p.key)}
                  style={{
                    paddingHorizontal: space.md,
                    paddingVertical: space.sm,
                    borderRadius: radius.pill,
                    borderWidth: 1,
                    borderColor: on ? colors.accent : colors.line,
                    backgroundColor: on ? colors.accent : colors.white,
                    marginRight: space.sm,
                    marginBottom: space.sm,
                  }}
                >
                  <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: on ? colors.white : colors.ink }}>
                    {on ? '✓ ' : ''}{p.label}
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
              borderRadius: radius.md,
              paddingHorizontal: space.md,
              paddingVertical: space.xs,
              marginBottom: space.xs,
            }}
          >
            <TextInput
              value={styleText}
              onChangeText={setStyleText}
              placeholder={
                lyrics
                  ? '직접 지시를 더하세요 — 예) 2절은 더 차갑게, 후렴은 한 줄로 반복'
                  : poetry
                    ? '직접 지시를 더하세요 — 예) 3연은 한 행만, 마지막은 질문으로'
                    : '직접 지시를 더하세요 — 예) 문단은 3개, 마지막 문장은 짧게'
              }
              placeholderTextColor={colors.muted}
              maxLength={200}
              // 안드로이드에서 글자의 아래쪽이 잘리지 않도록 높이와 위아래 여백을 넉넉히 준다.
              style={{
                minHeight: 54,
                paddingVertical: 14,
                fontFamily: fonts.sans,
                fontSize: 14,
                lineHeight: 20,
                color: colors.ink,
                textAlignVertical: 'center',
              }}
            />
          </View>
          <Text style={[type.small, { marginBottom: space.md }]} numberOfLines={2}>
            {stylePrompt ? `이 문체로 씁니다 · ${stylePrompt}` : '비워 두면 장르에 맞춰 알아서 맞춥니다.'}
          </Text>

          {/* 3) 분량 — 짧게(1~2) / 중간(4~5) / 길게(20) */}
          <StepLabel no="03" title="분량" hint="짧게는 가볍게, 길게는 한 권" />
          <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.sm }}>
            {groups.map((g) => {
              const on = g.key === groupKey;
              return (
                <Pressable
                  key={g.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => pickGroup(g.key)}
                  style={{
                    flex: 1,
                    paddingVertical: space.md,
                    paddingHorizontal: space.xs,
                    borderRadius: radius.md,
                    borderWidth: 1,
                    borderColor: on ? colors.ink : colors.line,
                    backgroundColor: on ? colors.ink : colors.white,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, color: on ? colors.white : colors.ink }}>{g.label}</Text>
                  <Text
                    style={{
                      fontFamily: fonts.sans,
                      fontSize: 11,
                      marginTop: 2,
                      textAlign: 'center',
                      color: on ? colors.line : colors.muted,
                    }}
                  >
                    {g.sub}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {group.counts.length > 1 ? (
            <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.md }}>
              {group.counts.map((n) => {
                const on = n === count;
                return (
                  <Pressable
                    key={n}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => setCount(n)}
                    style={{
                      flex: 1,
                      paddingVertical: space.sm,
                      borderRadius: radius.pill,
                      borderWidth: 1,
                      borderColor: on ? colors.accent : colors.line,
                      backgroundColor: on ? colors.tint : colors.white,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: on ? colors.accent : colors.ink }}>
                      {countPhrase(genre, n)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <View style={{ marginBottom: space.sm }} />
          )}

          {/* 목차 먼저: 4장 이상이면 AI가 목차만 짜고, 고친 뒤 1장씩 쓴다. */}
          {longEnough ? (
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: planFirst }}
              onPress={() => setPlanFirst((v) => !v)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: planFirst ? colors.tint : colors.white,
                borderWidth: 1,
                borderColor: planFirst ? colors.accent : colors.line,
                borderRadius: radius.md,
                paddingHorizontal: space.md,
                paddingVertical: space.md,
                marginBottom: space.md,
              }}
            >
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: planFirst ? colors.accent : colors.line,
                  backgroundColor: planFirst ? colors.accent : colors.white,
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginRight: space.md,
                }}
              >
                <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: colors.white }}>{planFirst ? '✓' : ''}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[type.label, { fontFamily: fonts.sansBold, color: planFirst ? colors.accent : colors.ink }]}>
                  목차 먼저 짜기
                </Text>
                <Text style={[type.small, { marginTop: 2 }]}>
                  {planFirst
                    ? 'AI가 장 제목·줄거리만 먼저 짭니다. 고친 뒤 1장씩 씁니다.'
                    : '끄면 목차 없이 고른 장수를 한 번에 씁니다.'}
                </Text>
              </View>
            </Pressable>
          ) : null}

          {/* 4) 내용 */}
          <StepLabel
            no="04"
            title={lyrics ? '가사로 만들 장면' : poetry ? '시로 만들 장면' : '내 글 · 경험'}
            hint={lyrics ? '후렴 한 줄' : poetry ? '이미지 한 줄' : '내 경험 6문장 또는 프롬프트 한 줄'}
          />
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
              placeholder={
                lyrics
                  ? '가사로 만들 이야기를 적어 주세요.\n\n예) 새벽 두 시 막차가 나를 두고 떠나 / 빈 승강장에 남은 건 내 그림자 하나'
                  : poetry
                    ? '시로 만들 장면이나 이미지를 적어 주세요.\n\n예) 겨울 창가에 앉은 서리, 그 너머로 보이던 아버지의 밭'
                    : '프롬프트 한 줄 또는 내 경험 6문장을 자유롭게 적어 주세요.\n\n예) 이사 가던 날, 벽에 남은 액자 자국을 한참 봤다.'
              }
              placeholderTextColor={colors.muted}
              multiline
              maxLength={800}
              textAlignVertical="top"
              style={{ minHeight: 150, fontFamily: fonts.sans, fontSize: 15, lineHeight: 24, color: colors.ink }}
            />
            <Text style={{ fontFamily: fonts.sans, fontSize: 11, color: colors.muted, textAlign: 'right' }}>{text.trim().length}/800</Text>
          </View>

          <Text style={[type.small, { marginTop: space.sm, marginBottom: space.sm }]}>이렇게 시작해 보세요</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.md }}>
            {sampleList.map((s) => (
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
              height: 58,
              borderRadius: radius.pill,
              backgroundColor: colors.accent,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.85 : 1,
              marginTop: space.xs,
            })}
          >
            <Text style={{ fontFamily: fonts.sansBold, fontSize: 17, color: colors.white }}>
              {willPlanToc ? `🧭 ${count}${unit} 목차 먼저 짜기` : '✨ 바로 작품 만들기'}
            </Text>
          </Pressable>

          <Text style={[type.small, { textAlign: 'center', marginTop: space.sm }]}>
            {GENRES.find((g) => g.key === genre)?.name ?? ''} · {lengthSummary(genre, count)} · {group.label}
            {willPlanToc ? ' · 목차 먼저' : ''}
            {picks.length ? ` · 문체 ${picks.length}개 조합` : ''}
          </Text>

          {!lyrics ? (
            <Pressable accessibilityRole="button" onPress={startStepByStep} style={{ paddingVertical: space.lg }}>
              <Text style={[type.small, { textAlign: 'center', textDecorationLine: 'underline' }]}>단계별로 인터뷰하며 쓰기</Text>
            </Pressable>
          ) : null}
        </>
      )}

      {sheetBook ? (
        <ContinueSheet
          visible
          bookId={sheetBook.id}
          bookTitle={sheetBook.title}
          genre={sheetBook.genre}
          existingCount={sheetBook.toc?.length ?? 0}
          onClose={() => setSheetBook(null)}
          onDone={(no) => {
            setSheetBook(null);
            router.replace({ pathname: '/read/[id]/[no]', params: { id: sheetBook.id, no: String(no) } });
          }}
        />
      ) : null}
    </Screen>
  );
}
