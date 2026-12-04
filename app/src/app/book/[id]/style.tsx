import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Card, Chip, ErrorText, Field, Loading, Screen, Title } from '../../../components/ui';
import { genreName } from '../../../lib/genres';
import {
  applyStyleToBook,
  fetchPrompts,
  fetchRefsByIds,
  fetchStyleRefs,
  MAX_REFS,
  savePrompt,
  type StylePrompt,
  type StyleRef,
} from '../../../lib/style';
import { supabase } from '../../../lib/supabase';
import { colors, space, type } from '../../../lib/theme';

type Book = { id: string; title: string; genre: string; style_prompt_id: string | null; style_ref_ids: string[] };

// 문체 정하기: ① 장르별 문체 프롬프트 고르기(또는 직접 쓰기) ② 기법을 빌릴 참고 작가 최대 5명
export default function StyleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [book, setBook] = useState<Book | null>(null);
  const [prompts, setPrompts] = useState<StylePrompt[]>([]);
  const [promptId, setPromptId] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [myTitle, setMyTitle] = useState('');
  const [myPrompt, setMyPrompt] = useState('');
  const [region, setRegion] = useState<'domestic' | 'foreign'>('domestic');
  const [query, setQuery] = useState('');
  const [refs, setRefs] = useState<StyleRef[] | null>(null);
  const [picked, setPicked] = useState<StyleRef[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 책과 프롬프트 불러오기
  useEffect(() => {
    (async () => {
      const { data, error: e } = await supabase
        .from('books')
        .select('id,title,genre,style_prompt_id,style_ref_ids')
        .eq('id', id)
        .single();
      if (e || !data) {
        setError(e?.message ?? '책을 찾을 수 없습니다.');
        return;
      }
      setBook(data as Book);
      try {
        const [ps, already] = await Promise.all([fetchPrompts(data.genre), fetchRefsByIds(data.style_ref_ids ?? [])]);
        setPrompts(ps);
        setPromptId(data.style_prompt_id ?? ps.find((p) => p.owner_id === null)?.id ?? null);
        setPicked(already);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [id]);

  // 참고 작가 목록 (국내/해외, 검색어가 바뀔 때마다)
  useEffect(() => {
    if (!book) return;
    const t = setTimeout(() => {
      setRefs(null);
      fetchStyleRefs({ genre: book.genre, region, query, limit: 50 })
        .then(setRefs)
        .catch((err) => setError(err instanceof Error ? err.message : String(err)));
    }, 250);
    return () => clearTimeout(t);
  }, [book, region, query]);

  const current = useMemo(() => prompts.find((p) => p.id === promptId) ?? null, [prompts, promptId]);
  const techniques = useMemo(() => [...new Set(picked.flatMap((r) => r.technique_tags))], [picked]);

  const toggle = (r: StyleRef) => {
    setError(null);
    if (picked.some((p) => p.id === r.id)) setPicked(picked.filter((p) => p.id !== r.id));
    else if (picked.length >= MAX_REFS) setError(`참고 작가는 ${MAX_REFS}명까지 고를 수 있습니다.`);
    else setPicked([...picked, r]);
  };

  const saveMine = async () => {
    if (!book) return;
    if (!myTitle.trim() || myPrompt.trim().length < 10) {
      setError('프롬프트 이름과 10자 이상의 내용을 적어 주세요.');
      return;
    }
    setBusy(true);
    try {
      const saved = await savePrompt({
        genre: book.genre,
        title: myTitle,
        prompt: myPrompt,
        refIds: picked.map((r) => r.id),
      });
      setPrompts([...prompts.filter((p) => !(p.owner_id && p.title === saved.title)), saved]);
      setPromptId(saved.id);
      setWriting(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!book) return;
    setBusy(true);
    try {
      await applyStyleToBook(book.id, promptId, picked.map((r) => r.id));
      router.replace({ pathname: '/book/[id]/interview', params: { id: book.id } });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  if (!book) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  return (
    <Screen>
      <Title sub={`${genreName(book.genre)} · ${book.title}`}>문체 정하기</Title>
      <Card style={{ backgroundColor: colors.tint, borderColor: colors.tint }}>
        <Text style={type.small}>
          가장 먼저 지키는 것은 당신의 문체입니다. 참고 작가는 이름을 흉내 내지 않고, 기법만 빌려 옵니다.
        </Text>
      </Card>

      {/* ① 문체 프롬프트 */}
      <Text style={[type.heading, { marginTop: space.lg, marginBottom: space.sm }]}>① 문체 프롬프트</Text>
      {prompts.map((p) => (
        <Pressable key={p.id} onPress={() => setPromptId(p.id)} accessibilityRole="radio"
          accessibilityState={{ checked: p.id === promptId }}>
          <Card style={p.id === promptId ? { borderColor: colors.accent, borderWidth: 2 } : undefined}>
            <Text style={type.label}>
              {p.owner_id ? '내 프롬프트' : '기본'} · {p.title}
              {p.owner_id ? ` (v${p.version})` : ''}
            </Text>
            <Text style={[type.small, { marginTop: space.xs }]} numberOfLines={3}>
              {p.prompt}
            </Text>
          </Card>
        </Pressable>
      ))}
      {writing ? (
        <Card>
          <Field label="프롬프트 이름" value={myTitle} onChangeText={setMyTitle} placeholder="예) 담백한 회상체" />
          <Field
            label="내 문체 지시"
            value={myPrompt}
            onChangeText={setMyPrompt}
            multiline
            maxLength={4000}
            placeholder="예) 문장은 짧게. 장면 하나로 시작하고, 결론은 독자에게 맡긴다. 감정어 대신 사물로 말한다."
          />
          <Button label="내 프롬프트 저장" onPress={saveMine} loading={busy} />
          <Text style={[type.small, { marginTop: space.sm }]}>같은 이름으로 다시 저장하면 버전이 올라갑니다.</Text>
        </Card>
      ) : (
        <Button
          variant="secondary"
          label="직접 쓰기 (현재 프롬프트에서 시작)"
          onPress={() => {
            setMyTitle(current?.owner_id ? current.title : '');
            setMyPrompt(current?.prompt ?? '');
            setWriting(true);
          }}
        />
      )}

      {/* ② 참고 작가 */}
      <Text style={[type.heading, { marginTop: space.xl, marginBottom: space.xs }]}>
        ② 기법을 빌릴 작가 ({picked.length}/{MAX_REFS})
      </Text>
      <Text style={[type.small, { marginBottom: space.sm }]}>
        장르별 국내 50명·해외 50명. 문학사·교과서·판매·영향력·문체 학습 가치 100점 기준(1차 추정).
      </Text>
      {techniques.length ? (
        <Card>
          <Text style={type.label}>빌려 올 기법</Text>
          <Text style={[type.body, { marginTop: space.xs }]}>{techniques.join(' · ')}</Text>
        </Card>
      ) : null}
      <View style={{ flexDirection: 'row', marginBottom: space.sm }}>
        <Chip label="국내" selected={region === 'domestic'} onPress={() => setRegion('domestic')} />
        <Chip label="해외" selected={region === 'foreign'} onPress={() => setRegion('foreign')} />
      </View>
      <Field value={query} onChangeText={setQuery} placeholder="작가 이름 또는 기법(예: 단문)으로 찾기" />
      {refs === null ? <Loading /> : null}
      {refs?.map((r) => {
        const on = picked.some((p) => p.id === r.id);
        return (
          <Pressable key={r.id} onPress={() => toggle(r)} accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}>
            <Card style={on ? { borderColor: colors.accent, borderWidth: 2 } : undefined}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={type.label}>
                  {r.region_rank}. {r.author_name}
                </Text>
                <Text style={type.small}>
                  {r.total_score}점{r.copyright === 'public_domain' ? ' · 저작권 만료' : ''}
                </Text>
              </View>
              <Text style={[type.small, { marginTop: space.xs }]}>{r.technique_tags.join(' · ')}</Text>
              {r.summary ? <Text style={[type.small, { marginTop: space.xs }]}>{r.summary}</Text> : null}
            </Card>
          </Pressable>
        );
      })}
      {refs?.length === 0 ? <Text style={type.small}>찾는 작가가 없습니다.</Text> : null}

      <ErrorText message={error} />
      <Button label="이 문체로 정하고 인터뷰 시작" onPress={apply} loading={busy} style={{ marginTop: space.lg }} />
    </Screen>
  );
}
