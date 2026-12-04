import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, Chip, ErrorText, Field, Loading, Screen, Title } from '../../../components/ui';
import { GENRE_DATA, type MaterialType } from '../../../lib/genreData';
import { supabase } from '../../../lib/supabase';
import { colors, space, type } from '../../../lib/theme';

type Material = { id: string; type: MaterialType; title: string; content: string };
type Plan = { title: string; summary: string; material_ids: string[] };

// 목차: 장르별 구조 틀을 골라 장 제목을 정하고, 장마다 쓸 소재 카드를 붙인다(AI 없이, 저자가 결정).
export default function Outline() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [genre, setGenre] = useState<string | null>(null);
  const [logline, setLogline] = useState('');
  const [materials, setMaterials] = useState<Material[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [open, setOpen] = useState<number | null>(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [{ data: book }, { data: mats }, { data: chs }] = await Promise.all([
        supabase.from('books').select('genre,logline').eq('id', id).single(),
        supabase.from('materials').select('id,type,title,content').eq('book_id', id).order('created_at'),
        supabase.from('chapters').select('no,title,summary,material_ids').eq('book_id', id).order('no'),
      ]);
      if (!book) return setError('책을 찾을 수 없습니다.');
      setGenre(book.genre);
      setLogline(book.logline ?? '');
      setMaterials((mats ?? []) as Material[]);
      setPlans(
        chs?.length
          ? chs.map((c) => ({ title: c.title, summary: c.summary, material_ids: c.material_ids ?? [] }))
          : [],
      );
    })();
  }, [id]);

  const structures = genre ? GENRE_DATA.structures[genre] ?? {} : {};
  const applyStructure = (name: string) =>
    setPlans(structures[name].map((t) => ({ title: t, summary: '', material_ids: [] })));

  const edit = (i: number, patch: Partial<Plan>) => setPlans(plans.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const toggleCard = (i: number, mid: string) => {
    const ids = plans[i].material_ids;
    edit(i, { material_ids: ids.includes(mid) ? ids.filter((x) => x !== mid) : [...ids, mid] });
  };
  const usedElsewhere = (i: number, mid: string) => plans.some((p, j) => j !== i && p.material_ids.includes(mid));

  const save = async () => {
    const valid = plans.filter((p) => p.title.trim());
    if (!valid.length) return setError('장을 하나 이상 만들어 주세요.');
    setBusy(true);
    setError(null);
    try {
      await supabase.from('books').update({ logline: logline.trim() }).eq('id', id);
      const rows = valid.map((p, i) => ({
        book_id: id,
        no: i + 1,
        title: p.title.trim(),
        summary: p.summary.trim(),
        material_ids: p.material_ids,
      }));
      const { error: e } = await supabase.from('chapters').upsert(rows, { onConflict: 'book_id,no' });
      if (e) throw e;
      // 장 수가 줄었으면 뒤쪽의 빈 장은 정리한다(이미 쓴 글이 있는 장은 남긴다)
      await supabase.from('chapters').delete().eq('book_id', id).gt('no', valid.length).eq('content', '');
      router.replace({ pathname: '/book/[id]', params: { id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  if (!genre) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  return (
    <Screen>
      <Title sub={GENRE_DATA.chapterUnit[genre]}>목차</Title>
      <Field
        label="이 책을 한 문장으로 (로그라인)"
        value={logline}
        onChangeText={setLogline}
        placeholder="예) 아무도 말하지 않던 새해 아침, 나는 처음으로 두려움을 인정했다"
        multiline
      />

      <Text style={[type.label, { marginBottom: space.sm }]}>구조 틀 고르기</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.md }}>
        {Object.keys(structures).map((name) => (
          <Chip key={name} label={name.replace(/_/g, ' ')} onPress={() => applyStructure(name)} />
        ))}
      </View>

      {plans.map((p, i) => (
        <Card key={i}>
          <Field label={`${i + 1}장`} value={p.title} onChangeText={(t) => edit(i, { title: t })} />
          <Field value={p.summary} onChangeText={(t) => edit(i, { summary: t })} placeholder="이 장에서 할 이야기 한 줄" />
          <Text onPress={() => setOpen(open === i ? null : i)} style={[type.small, { color: colors.accent }]}>
            소재 카드 {p.material_ids.length}장 {open === i ? '접기' : '붙이기'}
          </Text>
          {open === i ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: space.sm }}>
              {materials.map((m) => (
                <Chip
                  key={m.id}
                  label={`${usedElsewhere(i, m.id) ? '· ' : ''}${m.title || m.content.slice(0, 14)}`}
                  selected={p.material_ids.includes(m.id)}
                  onPress={() => toggleCard(i, m.id)}
                />
              ))}
              {!materials.length ? <Text style={type.small}>먼저 소재 카드를 만들어 주세요.</Text> : null}
            </View>
          ) : null}
          <Text
            onPress={() => setPlans(plans.filter((_, j) => j !== i))}
            style={[type.small, { marginTop: space.sm, textDecorationLine: 'underline' }]}
          >
            이 장 빼기
          </Text>
        </Card>
      ))}
      <Button
        variant="secondary"
        label="장 추가"
        onPress={() => setPlans([...plans, { title: '', summary: '', material_ids: [] }])}
      />
      <ErrorText message={error} />
      <Button label="목차 저장" onPress={save} loading={busy} style={{ marginTop: space.md }} />
    </Screen>
  );
}
