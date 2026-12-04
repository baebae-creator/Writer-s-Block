import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text } from 'react-native';
import { Button, Card, ErrorText, Loading, Screen, Title } from '../../../components/ui';
import { genreName } from '../../../lib/genres';
import { fetchRefsByIds, type StyleRef } from '../../../lib/style';
import { supabase } from '../../../lib/supabase';
import { space, type } from '../../../lib/theme';

type Book = {
  id: string;
  title: string;
  genre: string;
  one_liner: string;
  status: string;
  assist_level: string;
  style_ref_ids: string[];
  style_prompts: { title: string; owner_id: string | null } | null;
};

// 책 만들기 단계 안내. MVP 흐름: 문체 → 인터뷰 → 소재 카드 → 목차 → 집필(코치) → 표지 → 완성·공개
const STEPS = ['문체 정하기', '인터뷰', '소재 카드', '목차', '집필', '표지', '완성·공개'];

export default function BookHome() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [book, setBook] = useState<Book | null>(null);
  const [refs, setRefs] = useState<StyleRef[]>([]);
  const [answered, setAnswered] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      supabase
        .from('books')
        .select('id,title,genre,one_liner,status,assist_level,style_ref_ids,style_prompts(title,owner_id)')
        .eq('id', id)
        .single()
        .then(async ({ data, error: e }) => {
          if (e || !data) return setError(e?.message ?? '책을 찾을 수 없습니다.');
          const b = data as unknown as Book;
          setBook(b);
          setRefs(await fetchRefsByIds(b.style_ref_ids ?? []).catch(() => []));
          const { count } = await supabase
            .from('interview_answers')
            .select('id', { count: 'exact', head: true })
            .eq('book_id', b.id)
            .not('question_id', 'like', 'f-%');
          setAnswered(count ?? 0);
        });
    }, [id]),
  );

  if (!book) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;
  const styled = !!book.style_prompts || refs.length > 0;

  return (
    <Screen>
      <Title sub={genreName(book.genre)}>{book.title}</Title>
      <Card>
        <Text style={type.small}>시작한 한 줄</Text>
        <Text style={[type.body, { marginTop: space.xs }]}>{book.one_liner}</Text>
      </Card>

      <Card>
        <Text style={type.label}>문체</Text>
        <Text style={[type.small, { marginTop: space.xs }]}>
          {book.style_prompts
            ? `${book.style_prompts.owner_id ? '내 프롬프트' : '기본'} · ${book.style_prompts.title}`
            : '장르 기본 프롬프트'}
        </Text>
        {refs.length ? (
          <Text style={[type.small, { marginTop: space.xs }]}>
            빌려 올 기법: {[...new Set(refs.flatMap((r) => r.technique_tags))].join(' · ')}
          </Text>
        ) : null}
        <Button
          variant="secondary"
          label={styled ? '문체 바꾸기' : '문체 정하기'}
          onPress={() => router.push({ pathname: '/book/[id]/style', params: { id: book.id } })}
          style={{ marginTop: space.md }}
        />
      </Card>

      <Card>
        <Text style={type.label}>인터뷰</Text>
        <Text style={[type.small, { marginTop: space.xs }]}>
          {answered ? `${answered}개 질문에 답했습니다.` : '질문에 답하며 경험을 끄집어냅니다. 한 번에 2~3개씩.'}
        </Text>
        <Button
          label={answered ? '인터뷰 이어 하기' : '인터뷰 시작'}
          onPress={() => router.push({ pathname: '/book/[id]/interview', params: { id: book.id } })}
          style={{ marginTop: space.md }}
        />
      </Card>

      <Text style={[type.heading, { marginTop: space.lg, marginBottom: space.sm }]}>진행 순서</Text>
      {STEPS.map((s, i) => {
        const done = (i === 0 && styled) || (i === 1 && answered > 0);
        return (
          <Text key={s} style={[type.body, { marginBottom: space.xs }]}>
            {done ? '✓' : `${i + 1}.`} {s}
            {i > 1 ? <Text style={type.small}>  — 다음 업데이트</Text> : null}
          </Text>
        );
      })}
    </Screen>
  );
}
