import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import ContinueSheet from '../../components/ContinueSheet';
import { Button, ErrorText, Screen } from '../../components/ui';
import { isSafetyBlockedError, planToc, writeNewBook, type WriteProgress } from '../../lib/ai';
import { useAuth } from '../../lib/auth';
import {
  claimCreation, DAILY_LIMIT_MESSAGE, dailyLimitReached, fetchCreationStatus, isDailyLimitError, releaseCreation,
  useCreationStatus,
} from '../../lib/creation';
import { countObject, countPhrase, lengthGroups, type LengthKey } from '../../lib/lengths';
import { GENRES, type GenreKey } from '../../lib/genres';
import { composeStylePrompt, stylePresetsFor } from '../../lib/stylePresets';
import { supabase } from '../../lib/supabase';
import { colors, fonts, radius, space, type } from '../../lib/theme';

// 만들기 — 한 화면에서 끝난다.
// 위에서 아래로: 새 작품/이어 쓰기 → 장르 1줄 → 문체(접힌 줄) → 분량 3개 → 내 글 → 만들기.
// 문체 칩은 눌렀을 때만 펼친다. 처음 화면에는 꼭 필요한 것만 남긴다.
const ONESHOT_GENRES: GenreKey[] = ['essay', 'memoir', 'novel', 'poetry', 'practical', 'travel', 'philosophy', 'lyrics'];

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
  const [styleOpen, setStyleOpen] = useState(false);
  const [planFirst, setPlanFirst] = useState(false);
  const [busyKind, setBusyKind] = useState<'write' | 'toc'>('write');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<WriteProgress | null>(null);
  // 무료는 하루 1작품. 오늘 몫을 다 썼으면 만들기 전에 글로 Pro로 안내한다.
  const { status: daily, reload: reloadDaily } = useCreationStatus();
  const [paywall, setPaywall] = useState<{ body?: string } | null>(null);
  const limited = dailyLimitReached(daily);

  // 이어 쓰기: 내 책장에서 작품 고르기
  const [books, setBooks] = useState<ShelfBook[] | null>(null);
  const [booksError, setBooksError] = useState<string | null>(null);
  const [sheetBook, setSheetBook] = useState<ShelfBook | null>(null);

  const lyrics = genre === 'lyrics';
  const poetry = genre === 'poetry';
  const groups = lengthGroups(genre);
  const group = groups.find((g) => g.key === groupKey) ?? groups[0];
  // 장르마다 부르는 단위가 다르다: 가사는 파트, 시는 편, 나머지는 장.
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
  // 목차 먼저는 장편(단행본 150장+)에서만 고르는 선택지다. 기본은 바로 만들기(툭 툭).
  const willPlanToc = longEnough && planFirst;
  const unit = lyrics ? '파트' : poetry ? '편' : '장';

  // 접힌 문체 줄에 보일 한 줄 요약: "담담한 수필 + 1인칭 · 직접 지시"
  const styleSummary = useMemo(() => {
    const labels = picks.map((k) => presets.find((p) => p.key === k)?.label).filter((v): v is string => !!v);
    const head = labels.length
      ? labels.slice(0, 2).join(' + ') + (labels.length > 2 ? ` 외 ${labels.length - 2}` : '')
      : '';
    const tail = styleText.trim() ? '직접 지시' : '';
    return [head, tail].filter(Boolean).join(' · ') || '선택 안 함';
  }, [picks, presets, styleText]);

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
    let createdId: string | null = null;

    try {
      const current = await ensureSession();

      // 무료는 하루 1작품. 오늘 몫을 다 썼으면 작품을 열기 전에 구독으로 안내한다.
      if (dailyLimitReached(await fetchCreationStatus())) {
        setBusy(false);
        setPaywall({ body: DAILY_LIMIT_MESSAGE });
        return;
      }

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
      createdId = book.id;

      // 오늘 몫을 서버에 잡는다(원자적). 다른 기기에서 먼저 썼으면 여기서 막히고 연 책은 지운다.
      const claim = await claimCreation(book.id);
      reloadDaily();
      if (claim && !claim.allowed) {
        await supabase.from('books').delete().eq('id', book.id);
        setBusy(false);
        setPaywall({ body: claim.message ?? DAILY_LIMIT_MESSAGE });
        return;
      }

      // 목차 먼저: 본문을 한꺼번에 쓰지 않고, 제목·줄거리만 받아 목차 화면으로 넘긴다.
      // 거기서 고치고, 순서를 바꾸고, '1장씩' 쓰면 된다.
      if (willPlanToc) {
        const plan = await planToc(book.id, raw, genre, {
          chapterCount: count,
          stylePrompt,
        }).catch((e) => {
          if (isDailyLimitError(e) || isSafetyBlockedError(e)) throw e;
          return null;
        });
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
      let writeError: unknown = null;
      try {
        result = await writeNewBook(book.id, raw, genre, {
          count,
          stylePrompt,
          onProgress: setProgress,
        });
      } catch (e) {
        writeError = e;
        result = null;
      }
      // 서버가 '오늘 무료 작품 다 씀'·'안전 정책'으로 막았으면 여기서 멈추고 알린다(빈 책은 지운다).
      if (writeError && (isDailyLimitError(writeError) || isSafetyBlockedError(writeError))) throw writeError;

      // 서버가 한 장도 저장하지 못했으면 앱이 마저 채운다. 그래도 작품은 열린다.
      if (!result || !result.chapters.length) {
        const chapter = result?.chapters?.[0];
        await supabase.from('chapters').insert({
          book_id: book.id,
          no: 1,
          title: chapter?.title ?? `1${unit}`,
          summary: '',
          content: chapter?.content ?? raw,
          source: 'ai_draft',
        });
        if (result?.title) await supabase.from('books').update({ title: result.title, logline: result.logline }).eq('id', book.id);
        Alert.alert('작품을 열었어요', result?.notice ?? 'AI가 지금 응답하지 않아 적어 주신 문장으로 첫 장을 만들었어요.');
      } else if (result.written < count) {
        Alert.alert(
          `${result.written}${unit}까지 썼어요`,
          result.notice ?? '잠시 후 이어 쓰기로 남은 장을 마저 쓸 수 있어요.',
        );
      }

      setStyleText('');
      setPicks([]);
      router.replace({ pathname: '/read/[id]/[no]', params: { id: book.id, no: '1' } });
    } catch (e) {
      setBusy(false);
      // 서버가 '오늘 무료 작품 다 씀'으로 막았으면 연 책을 지우고 구독으로 안내한다.
      if (isDailyLimitError(e)) {
        if (createdId) await supabase.from('books').delete().eq('id', createdId).then(() => undefined, () => undefined);
        reloadDaily();
        setPaywall({ body: e instanceof Error ? e.message : DAILY_LIMIT_MESSAGE });
        return;
      }
      // 안전 정책에 걸렸으면 오늘 몫을 돌려주고(아무 장도 안 썼을 때) 바로 다시 시도할 수 있게 한다.
      if (isSafetyBlockedError(e)) {
        if (createdId) {
          const freed = await releaseCreation(createdId);
          if (freed) await supabase.from('books').delete().eq('id', createdId).then(() => undefined, () => undefined);
        }
        reloadDaily();
      }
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
    // 단계별로 쓰는 길도 '새 작품'이다. 무료는 하루 1작품까지만.
    if (dailyLimitReached(await fetchCreationStatus())) {
      setPaywall({ body: DAILY_LIMIT_MESSAGE });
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
    // 오늘 몫을 서버에 잡는다. 이미 다른 작품으로 썼다면 연 책을 지우고 구독으로 안내한다.
    const claim = await claimCreation(data.id);
    reloadDaily();
    if (claim && !claim.allowed) {
      await supabase.from('books').delete().eq('id', data.id);
      setPaywall({ body: claim.message ?? DAILY_LIMIT_MESSAGE });
      return;
    }
    setText('');
    router.push({ pathname: '/book/[id]/style', params: { id: data.id } });
  };

  if (busy) {
    const done = progress?.written ?? 0;
    const pct = count ? Math.min(100, Math.round((done / count) * 100)) : 0;
    return (
      <Screen scroll={false}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingBottom: space.xxl }}>
          <ActivityIndicator color={colors.accent} size="large" />
          <Text style={[type.title, { marginTop: space.xl, textAlign: 'center' }]}>
            {busyKind === 'toc' ? '목차를 짜고 있어요…' : lyrics ? '가사를 쓰고 있어요…' : '작품을 엮고 있어요…'}
          </Text>
          <Text style={[type.small, { marginTop: space.xs, marginBottom: space.lg, textAlign: 'center' }]}>
            {busyKind === 'toc'
              ? `${GENRES.find((g) => g.key === genre)?.name ?? ''} ${count}${unit} · 제목과 줄거리만 먼저`
              : `${count}${unit} 가운데 ${done}${unit} · ${group.label} 분량`}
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
      <Text style={type.brand}>GLOW · 글로</Text>

      {/* 새 작품 / 이어 쓰기 */}
      <View
        style={{
          flexDirection: 'row',
          backgroundColor: colors.white,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: radius.pill,
          padding: 3,
          marginTop: space.sm,
          marginBottom: space.md,
        }}
      >
        {(
          [
            { key: 'new', label: '✨ 새 작품' },
            { key: 'continue', label: '✍️ 이어 쓰기' },
          ] as const
        ).map((m) => {
          const on = m.key === mode;
          return (
            <Pressable
              key={m.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => setMode(m.key)}
              style={{
                flex: 1,
                height: 38,
                borderRadius: radius.pill,
                backgroundColor: on ? colors.ink : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontFamily: on ? fonts.sansBold : fonts.sansMedium, fontSize: 14, color: on ? colors.white : colors.muted }}>
                {m.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {mode === 'continue' ? (
        <View>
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
                    flexDirection: 'row',
                    alignItems: 'center',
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
                  <View style={{ flex: 1 }}>
                    <Text style={[type.label, { fontFamily: fonts.sansBold }]} numberOfLines={2}>
                      {b.title}
                    </Text>
                    <Text style={[type.small, { marginTop: 2 }]}>
                      {g?.name ?? '작품'} · {n}
                      {b.genre === 'lyrics' ? '파트' : b.genre === 'poetry' ? '편' : '장'}
                    </Text>
                  </View>
                  <Text style={[type.small, { color: colors.accent, fontFamily: fonts.sansBold }]}>이어 쓰기 ›</Text>
                </Pressable>
              );
            })
          )}
        </View>
      ) : (
        <View>
          {/* 장르 — 한 줄, 옆으로 넘겨 고른다 */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -space.xl, marginBottom: space.sm }}
            contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.xl }}
          >
            {genreNames.map((g) => {
              const on = g.key === genre;
              return (
                <Pressable
                  key={g.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => setGenre(g.key as GenreKey)}
                  style={{
                    height: 38,
                    paddingHorizontal: space.lg,
                    borderRadius: radius.pill,
                    borderWidth: 1,
                    borderColor: on ? colors.ink : colors.line,
                    backgroundColor: on ? colors.ink : colors.white,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontFamily: on ? fonts.sansBold : fonts.sansMedium, fontSize: 14, color: on ? colors.white : colors.ink }}>
                    {g.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* 문체 — 한 줄로 접어 두고, 눌렀을 때만 칩을 펼친다 */}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: styleOpen }}
            onPress={() => setStyleOpen((v) => !v)}
            style={{
              height: 44,
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: space.md,
              borderRadius: radius.pill,
              borderWidth: 1,
              borderColor: styleOpen ? colors.ink : colors.line,
              backgroundColor: colors.white,
              marginBottom: space.sm,
            }}
          >
            <Text style={{ fontFamily: fonts.sansBold, fontSize: 12, letterSpacing: 0.4, color: colors.muted, marginRight: space.sm }}>
              문체
            </Text>
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                fontFamily: fonts.sansMedium,
                fontSize: 13,
                color: styleSummary === '선택 안 함' ? colors.muted : colors.ink,
              }}
            >
              {styleSummary}
            </Text>
            <Text style={{ fontSize: 11, color: colors.muted }}>{styleOpen ? '▴' : '▾'}</Text>
          </Pressable>

          {styleOpen ? (
            <View style={{ marginBottom: space.sm }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.xs }}>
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
                        paddingVertical: 7,
                        borderRadius: radius.pill,
                        borderWidth: 1,
                        borderColor: on ? colors.accent : colors.line,
                        backgroundColor: on ? colors.accent : colors.white,
                        marginRight: space.sm,
                        marginBottom: space.sm,
                      }}
                    >
                      <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: on ? colors.white : colors.ink }}>
                        {on ? '✓ ' : ''}
                        {p.label}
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
                }}
              >
                <TextInput
                  value={styleText}
                  onChangeText={setStyleText}
                  placeholder={
                    lyrics
                      ? '직접 지시 — 예) 후렴은 한 줄로 반복'
                      : poetry
                        ? '직접 지시 — 예) 마지막 연은 질문으로'
                        : '직접 지시 — 예) 문단은 3개, 마지막 문장은 짧게'
                  }
                  placeholderTextColor={colors.muted}
                  maxLength={200}
                  // 안드로이드에서 글자의 아래쪽이 잘리지 않도록 높이와 위아래 여백을 넉넉히 준다.
                  style={{
                    minHeight: 52,
                    paddingVertical: 13,
                    fontFamily: fonts.sans,
                    fontSize: 14,
                    lineHeight: 20,
                    color: colors.ink,
                    textAlignVertical: 'center',
                  }}
                />
              </View>
            </View>
          ) : null}

          {/* 분량 — 3개를 한 줄에, 고른 묶음 안에서 장수를 한 번 더 고른다 */}
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
            {groups.map((g) => {
              const on = g.key === groupKey;
              const span =
                g.counts.length > 1
                  ? `${g.counts[0]}·${g.counts[g.counts.length - 1]}${unit}`
                  : `${g.counts[0]}${unit}`;
              return (
                <Pressable
                  key={g.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => pickGroup(g.key)}
                  style={{
                    flex: 1,
                    minHeight: 62,
                    paddingVertical: 10,
                    borderRadius: radius.md,
                    borderWidth: 1,
                    borderColor: on ? colors.ink : colors.line,
                    backgroundColor: on ? colors.ink : colors.white,
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 3,
                  }}
                >
                  <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, lineHeight: 19, color: on ? colors.white : colors.ink }}>{g.label}</Text>
                  <Text style={{ fontFamily: fonts.sans, fontSize: 11, lineHeight: 16, color: on ? colors.line : colors.muted }}>{span}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm, marginBottom: space.md }}>
            <View style={{ flexDirection: 'row', gap: 6, flex: 1 }}>
              {group.counts.length > 1 ? (
                group.counts.map((n) => {
                  const on = n === count;
                  return (
                    <Pressable
                      key={n}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => setCount(n)}
                      style={{
                        paddingHorizontal: space.md,
                        height: 32,
                        borderRadius: radius.pill,
                        borderWidth: 1,
                        borderColor: on ? colors.accent : colors.line,
                        backgroundColor: on ? colors.tint : colors.white,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text style={{ fontFamily: fonts.sansBold, fontSize: 12, color: on ? colors.accent : colors.ink }}>
                        {countPhrase(genre, n)}
                      </Text>
                    </Pressable>
                  );
                })
              ) : (
                <Text style={[type.small]}>{countPhrase(genre, count)} 한 권</Text>
              )}
            </View>
            {longEnough ? (
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: planFirst }}
                onPress={() => setPlanFirst((v) => !v)}
                style={{
                  height: 32,
                  paddingHorizontal: space.md,
                  borderRadius: radius.pill,
                  borderWidth: 1,
                  borderColor: planFirst ? colors.accent : colors.line,
                  backgroundColor: planFirst ? colors.tint : colors.white,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12, color: planFirst ? colors.accent : colors.muted }}>
                  {planFirst ? '✓ ' : ''}목차 먼저 (장편)
                </Text>
              </Pressable>
            ) : null}
          </View>

          {/* 목차 먼저는 장편에서만 — 기본은 바로 만들기 */}
          {longEnough ? (
            <Text style={[type.small, { marginTop: -space.xs, marginBottom: space.md }]}>
              {planFirst
                ? '제목·줄거리 목차를 먼저 짜고, 장은 나중에 한 장씩 씁니다.'
                : '바로 만들기가 기본이에요. 단행본처럼 아주 길게(150장 이상) 쓸 때만 목차 먼저를 켜세요.'}
            </Text>
          ) : null}

          {/* 내 글 — 화면 가운데의 큰 입력칸 */}
          <View
            style={{
              backgroundColor: colors.white,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: radius.lg,
              paddingHorizontal: space.md,
              paddingTop: space.sm,
              paddingBottom: space.xs,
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
                  ? '가사로 만들 장면 한 줄'
                  : poetry
                    ? '시로 만들 이미지 한 줄'
                    : '내 경험 6문장, 또는 프롬프트 한 줄'
              }
              placeholderTextColor={colors.muted}
              multiline
              maxLength={800}
              textAlignVertical="top"
              style={{ minHeight: 132, fontFamily: fonts.sans, fontSize: 15, lineHeight: 23, color: colors.ink }}
            />
            <Text style={{ fontFamily: fonts.sans, fontSize: 11, color: colors.muted, textAlign: 'right' }}>{text.trim().length}/800</Text>
          </View>

          {/* 예시 — 한 줄, 눌러서 채운다 */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -space.xl, marginTop: space.sm }}
            contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.xl }}
          >
            {sampleList.map((s) => (
              <Pressable
                key={s.label}
                accessibilityRole="button"
                onPress={() => {
                  setText(s.text);
                  setError(null);
                }}
                style={{
                  height: 32,
                  paddingHorizontal: space.md,
                  borderRadius: radius.pill,
                  borderWidth: 1,
                  borderColor: colors.line,
                  backgroundColor: colors.paper,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontFamily: fonts.sans, fontSize: 12, color: colors.muted }}>＋ {s.label}</Text>
              </Pressable>
            ))}
          </ScrollView>

          <ErrorText message={error} />

          {/* 오늘 무료 작품 생성 상태 — 누르면 글로 Pro 안내 */}
          {daily && !daily.pro ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/subscribe', params: { reason: 'daily' } })}
              style={{
                alignSelf: 'center',
                flexDirection: 'row',
                alignItems: 'center',
                height: 32,
                paddingHorizontal: space.md,
                borderRadius: radius.pill,
                borderWidth: 1,
                borderColor: limited ? colors.accent : colors.line,
                backgroundColor: limited ? colors.tint : colors.white,
                marginBottom: space.sm,
              }}
            >
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12, color: limited ? colors.accent : colors.muted }}>
                {limited ? `오늘 무료 작품 ${daily.used}/${daily.limit} 사용` : `오늘 무료 작품 ${daily.used}/${daily.limit}`}
                {' · '}Pro는 무제한 ›
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            onPress={make}
            style={({ pressed }) => ({
              height: 56,
              borderRadius: radius.pill,
              backgroundColor: colors.accent,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.85 : 1,
              marginTop: space.md,
            })}
          >
            <Text style={{ fontFamily: fonts.sansBold, fontSize: 17, color: colors.white }}>
              {willPlanToc ? '목차 짜기' : '만들기'}
            </Text>
          </Pressable>

          {!lyrics ? (
            <Pressable accessibilityRole="button" onPress={startStepByStep} style={{ paddingVertical: space.md }}>
              <Text style={[type.small, { textAlign: 'center', textDecorationLine: 'underline' }]}>단계별로 인터뷰하며 쓰기</Text>
            </Pressable>
          ) : null}
        </View>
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

      <PaywallSheet visible={!!paywall} body={paywall?.body} onClose={() => setPaywall(null)} />
    </Screen>
  );
}

// 오늘 무료 작품을 다 쓴 뒤 — 조용히 막지 않고 글로 Pro로 안내한다.
function PaywallSheet({ visible, body, onClose }: { visible: boolean; body?: string; onClose: () => void }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        onPress={onClose}
        style={{ flex: 1, backgroundColor: 'rgba(26,24,22,0.45)', justifyContent: 'center', padding: space.xl }}
      >
        <Pressable onPress={() => {}} style={{ backgroundColor: colors.paper, borderRadius: radius.lg, padding: space.xl }}>
          <Text style={type.brand}>GLOW · 글로 PRO</Text>
          <Text style={[type.title, { marginTop: space.sm }]}>오늘 무료 작품은{`\n`}다 만들었어요</Text>
          <Text style={[type.body, { marginTop: space.sm }]}>{body ?? DAILY_LIMIT_MESSAGE}</Text>
          <View style={{ marginTop: space.lg }}>
            <Button
              label="글로 Pro 보기 · 월 3,000원"
              onPress={() => {
                onClose();
                router.push({ pathname: '/subscribe', params: { reason: 'daily' } });
              }}
            />
            <Pressable accessibilityRole="button" onPress={onClose} style={{ paddingVertical: space.md }}>
              <Text style={[type.small, { textAlign: 'center' }]}>내일 다시 만들기</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
