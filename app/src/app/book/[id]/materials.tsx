import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, Chip, ErrorText, Field, Loading, Screen, Title } from '../../../components/ui';
import { extractMaterials, type DraftCard } from '../../../lib/ai';
import { GENRE_DATA, type MaterialType } from '../../../lib/genreData';
import { updateOutcome } from '../../../lib/style';
import { supabase } from '../../../lib/supabase';
import { colors, space, type } from '../../../lib/theme';

type Material = { id: string; type: MaterialType; title: string; content: string };
const TYPES = Object.keys(GENRE_DATA.materialTypes) as MaterialType[];
const typeName = (t: MaterialType) => GENRE_DATA.materialTypes[t]?.name ?? t;

// 소재 카드: 인터뷰 답을 장면·인물·감정·통찰·말·사물·사실 카드로 나눈다. 저자가 검토하고 고친 뒤 저장.
export default function Materials() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [saved, setSaved] = useState<Material[] | null>(null);
  const [drafts, setDrafts] = useState<DraftCard[] | null>(null);
  const [gen, setGen] = useState<{ id: string | null; original: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchSaved = useCallback(
    () =>
      supabase
        .from('materials')
        .select('id,type,title,content')
        .eq('book_id', id)
        .order('created_at')
        .then(({ data, error: e }) => (e ? setError(e.message) : setSaved((data ?? []) as Material[]))),
    [id],
  );

  useEffect(() => {
    fetchSaved();
  }, [fetchSaved]);

  const extract = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await extractMaterials(id);
      setDrafts(res.cards);
      setGen({ id: res.generation_id, original: JSON.stringify(res.cards) });
      setNotice(res.notice ?? (res.model === 'rule-based' ? '답변을 그대로 카드로 만들었습니다. 다듬어 주세요.' : null));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const edit = (i: number, patch: Partial<DraftCard>) =>
    setDrafts((d) => d && d.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  const saveDrafts = async () => {
    if (!drafts) return;
    const keep = drafts.filter((c) => c.content.trim());
    setBusy(true);
    try {
      if (keep.length) {
        const { error: e } = await supabase.from('materials').insert(
          keep.map((c) => ({
            book_id: id,
            type: c.type,
            title: c.title.trim(),
            content: c.content.trim(),
            tags: c.tags,
            source: c.source || null,
          })),
        );
        if (e) throw e;
      }
      // 저자 반응 기록: 그대로면 채택, 고쳤으면 수정 채택, 다 지웠으면 거절
      if (gen?.id) {
        const final = JSON.stringify(keep);
        await updateOutcome({
          generationId: gen.id,
          outcome: !keep.length ? 'rejected' : final === gen.original ? 'accepted' : 'edited',
          aiText: gen.original,
          finalText: final,
        });
      }
      setDrafts(null);
      setGen(null);
      setNotice(null);
      await fetchSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (mid: string) => {
    await supabase.from('materials').delete().eq('id', mid);
    setSaved((s) => s && s.filter((m) => m.id !== mid));
  };

  const addEmpty = () =>
    setDrafts([...(drafts ?? []), { type: 'scene', title: '', content: '', tags: [], source: 'manual' }]);

  if (saved === null) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  return (
    <Screen>
      <Title sub="책의 재료. 당신이 한 말을 그대로 살립니다">소재 카드</Title>

      {drafts ? (
        <>
          {notice ? <Text style={[type.small, { marginBottom: space.md }]}>{notice}</Text> : null}
          {drafts.map((c, i) => (
            <Card key={i}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {TYPES.map((t) => (
                  <Chip key={t} label={typeName(t)} selected={c.type === t} onPress={() => edit(i, { type: t })} />
                ))}
              </View>
              <Field value={c.title} onChangeText={(t) => edit(i, { title: t })} placeholder="카드 제목" />
              <Field value={c.content} onChangeText={(t) => edit(i, { content: t })} multiline />
              <Text
                onPress={() => setDrafts(drafts.filter((_, j) => j !== i))}
                style={[type.small, { textDecorationLine: 'underline' }]}
              >
                이 카드 빼기
              </Text>
            </Card>
          ))}
          <Button variant="secondary" label="카드 직접 추가" onPress={addEmpty} />
          <ErrorText message={error} />
          <Button label={`카드 ${drafts.length}장 저장`} onPress={saveDrafts} loading={busy} style={{ marginTop: space.md }} />
        </>
      ) : (
        <>
          {saved.length === 0 ? (
            <Card style={{ backgroundColor: colors.tint, borderColor: colors.tint }}>
              <Text style={type.body}>인터뷰 답변을 카드로 나눕니다. 나온 카드는 저장 전에 고치거나 뺄 수 있습니다.</Text>
            </Card>
          ) : null}
          {saved.map((m) => (
            <Card key={m.id}>
              <Text style={[type.small, { color: colors.accent }]}>{typeName(m.type)}</Text>
              {m.title ? <Text style={[type.label, { marginTop: space.xs }]}>{m.title}</Text> : null}
              <Text style={[type.body, { marginTop: space.xs }]} numberOfLines={4}>
                {m.content}
              </Text>
              <Text onPress={() => remove(m.id)} style={[type.small, { marginTop: space.sm, textDecorationLine: 'underline' }]}>
                삭제
              </Text>
            </Card>
          ))}
          <ErrorText message={error} />
          <Button
            label={saved.length ? '인터뷰에서 카드 더 뽑기' : '인터뷰 답변으로 카드 만들기'}
            onPress={extract}
            loading={busy}
          />
          <Button variant="secondary" label="카드 직접 추가" onPress={addEmpty} style={{ marginTop: space.md }} />
          {saved.length ? (
            <Button
              label="목차 짜러 가기"
              onPress={() => router.push({ pathname: '/book/[id]/outline', params: { id } })}
              style={{ marginTop: space.md }}
            />
          ) : null}
        </>
      )}
    </Screen>
  );
}
