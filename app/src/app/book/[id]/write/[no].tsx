import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, Chip, ErrorText, Field, Loading, Screen, Title } from '../../../../components/ui';
import { writingHelp, type WritingHelp } from '../../../../lib/ai';
import { GENRE_DATA, type MaterialType } from '../../../../lib/genreData';
import { aiKeptRatio, splitSentences, updateOutcome } from '../../../../lib/style';
import { supabase } from '../../../../lib/supabase';
import { colors, space, type } from '../../../../lib/theme';

type Chapter = {
  id: string;
  no: number;
  title: string;
  summary: string;
  material_ids: string[];
  content: string;
  author_text: string;
  source: string;
};
type Material = { id: string; type: MaterialType; title: string; content: string };
type Level = 'coach' | 'continue' | 'polish';

const LEVELS: { key: Level; name: string; hint: string }[] = [
  { key: 'coach', name: '코치', hint: '질문과 방향만. AI가 문장을 쓰지 않습니다.' },
  { key: 'continue', name: '이어쓰기', hint: '다음 1~2문단 방향을 두 가지 제안합니다. 고르거나 고쳐 쓰세요.' },
  { key: 'polish', name: '다듬기', hint: '맞춤법·중복만 최소로. 문장 구조는 바꾸지 않습니다.' },
];
const TARGET = 2500; // 짧은 책 기준 한 장 목표 글자 수

// 집필: 저자가 쓰고, AI는 고른 도움 단계 안에서만 돕는다. 저장할 때 저자 문장 비율을 계산한다.
export default function Write() {
  const { id, no } = useLocalSearchParams<{ id: string; no: string }>();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [text, setText] = useState('');
  const [level, setLevel] = useState<Level>('coach');
  const [aiInserted, setAiInserted] = useState<string[]>([]);
  const [help, setHelp] = useState<(WritingHelp & { mode: Level }) | null>(null);
  const [busy, setBusy] = useState<'help' | 'save' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [{ data: book }, { data: ch, error: e }] = await Promise.all([
        supabase.from('books').select('assist_level').eq('id', id).single(),
        supabase
          .from('chapters')
          .select('id,no,title,summary,material_ids,content,author_text,source')
          .eq('book_id', id)
          .eq('no', Number(no))
          .single(),
      ]);
      if (e || !ch) return setError(e?.message ?? '장을 찾을 수 없습니다.');
      setChapter(ch as Chapter);
      setText(ch.content);
      if (book && ['coach', 'continue', 'polish'].includes(book.assist_level)) setLevel(book.assist_level as Level);
      if (ch.material_ids?.length) {
        const { data } = await supabase.from('materials').select('id,type,title,content').in('id', ch.material_ids);
        setMaterials((data ?? []) as Material[]);
      }
    })();
  }, [id, no]);

  const changeLevel = async (l: Level) => {
    setLevel(l);
    setHelp(null);
    await supabase.from('books').update({ assist_level: l }).eq('id', id);
  };

  const askHelp = async () => {
    if (!chapter) return;
    if (text.trim().length < 30) return setError('먼저 30자 이상 직접 써 주세요. AI는 당신이 쓴 글을 보고 돕습니다.');
    setBusy('help');
    setError(null);
    try {
      const res = await writingHelp(id, level, text, chapter.id);
      setHelp({ ...res, mode: level });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  // 이어쓰기 응답을 [제안 1], [제안 2]로 나눈다
  const suggestions =
    help?.mode === 'continue' && help.model !== 'rule-based'
      ? help.output
          .split(/\[제안\s*\d\]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const feedback = async (outcome: 'accepted' | 'rejected', inserted?: string) => {
    if (help?.generation_id) {
      await updateOutcome({
        generationId: help.generation_id,
        outcome,
        aiText: help.output,
        finalText: inserted,
        rating: outcome === 'accepted' ? 4 : 2,
      }).catch(() => undefined);
    }
    if (inserted) {
      setText((t) => `${t.trimEnd()}\n\n${inserted}`);
      setAiInserted((a) => [...a, inserted]);
    }
    setHelp(null);
  };

  const save = async () => {
    if (!chapter) return;
    setBusy('save');
    setError(null);
    try {
      // AI 문장 = 이전에 저장된 글 중 저자 원고에 없던 문장 + 이번에 넣은 제안의 문장.
      // 저자가 고쳐 쓴 문장은 저자 문장으로 본다.
      const prevAi = splitSentences(chapter.content).filter((s) => !chapter.author_text.includes(s));
      const aiSentences = new Set([...prevAi, ...aiInserted.flatMap(splitSentences)]);
      const aiKept = aiSentences.size ? aiKeptRatio([...aiSentences].join('\n'), text) : 0;
      const source = aiKept > 0 ? 'ai_assisted' : 'author';
      const authorText = splitSentences(text).filter((s) => !aiSentences.has(s)).join('\n');
      const retention = Math.round((1 - aiKept) * 1000) / 1000;
      const { error: e } = await supabase
        .from('chapters')
        .update({ content: text, author_text: authorText, source, author_retention: retention })
        .eq('id', chapter.id);
      if (e) throw e;
      const { count } = await supabase
        .from('chapter_versions')
        .select('id', { count: 'exact', head: true })
        .eq('chapter_id', chapter.id);
      await supabase
        .from('chapter_versions')
        .insert({ chapter_id: chapter.id, version: (count ?? 0) + 1, source, content: text });
      setChapter({ ...chapter, content: text, author_text: authorText, source });
      setAiInserted([]);
      setMessage(`저장했습니다 · 저자가 쓴 문장 ${Math.round(retention * 100)}%`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  if (!chapter) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;
  const chars = text.replace(/\s/g, '').length;

  return (
    <Screen>
      <Title sub={chapter.summary || undefined}>{`${chapter.no}장 · ${chapter.title}`}</Title>

      {materials.length ? (
        <Card style={{ backgroundColor: colors.tint, borderColor: colors.tint }}>
          <Text style={[type.label, { marginBottom: space.xs }]}>이 장의 재료</Text>
          {materials.map((m) => (
            <Text key={m.id} style={[type.small, { marginTop: space.xs }]}>
              [{GENRE_DATA.materialTypes[m.type]?.name}] {m.content}
            </Text>
          ))}
        </Card>
      ) : null}

      <Field
        value={text}
        onChangeText={(t) => {
          setText(t);
          setMessage(null);
        }}
        multiline
        placeholder="재료 카드의 장면 하나에서 시작해 보세요. 말하듯이 써도 됩니다."
        style={{ minHeight: 320, lineHeight: 26 }}
      />
      <Text style={[type.small, { marginBottom: space.md }]}>
        {chars.toLocaleString()} / {TARGET.toLocaleString()}자 (공백 제외)
      </Text>

      <Text style={[type.label, { marginBottom: space.sm }]}>AI 도움 단계</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {LEVELS.map((l) => (
          <Chip key={l.key} label={l.name} selected={level === l.key} onPress={() => changeLevel(l.key)} />
        ))}
      </View>
      <Text style={[type.small, { marginBottom: space.md }]}>{LEVELS.find((l) => l.key === level)?.hint}</Text>
      <Button variant="secondary" label="이 글 보고 도와줘" onPress={askHelp} loading={busy === 'help'} />

      {help ? (
        <Card style={{ marginTop: space.md }}>
          {help.notice ? <Text style={[type.small, { marginBottom: space.sm }]}>{help.notice}</Text> : null}
          {suggestions.length ? (
            suggestions.map((s, i) => (
              <View key={i} style={{ marginBottom: space.md }}>
                <Text style={[type.small, { color: colors.accent }]}>제안 {i + 1}</Text>
                <Text style={[type.body, { marginVertical: space.xs }]}>{s}</Text>
                <Button variant="secondary" label="이 제안 넣고 고쳐 쓰기" onPress={() => feedback('accepted', s)} />
              </View>
            ))
          ) : (
            <Text style={type.body}>{help.output}</Text>
          )}
          <View style={{ flexDirection: 'row', marginTop: space.sm }}>
            {!suggestions.length && help.generation_id ? (
              <Chip label="도움 됐어요" onPress={() => feedback('accepted')} />
            ) : null}
            <Chip label={suggestions.length ? '둘 다 버리기' : '닫기'} onPress={() => feedback('rejected')} />
          </View>
        </Card>
      ) : null}

      <ErrorText message={error} />
      {message ? <Text style={[type.small, { marginTop: space.md }]}>{message}</Text> : null}
      <Button label="저장" onPress={save} loading={busy === 'save'} style={{ marginTop: space.md }} />
    </Screen>
  );
}
