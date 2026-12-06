import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Card, ErrorText, Loading, Screen, Title } from '../../../components/ui';
import { genreName } from '../../../lib/genres';
import { fetchRefsByIds, type StyleRef } from '../../../lib/style';
import { supabase } from '../../../lib/supabase';
import { colors, space, type } from '../../../lib/theme';

type Book = {
  id: string;
  title: string;
  genre: string;
  one_liner: string;
  logline: string;
  status: string;
  style_ref_ids: string[];
  style_prompts: { title: string; owner_id: string | null } | null;
};
type ChapterRow = { no: number; title: string; content: string; author_retention: number };

// 책 홈: 단계별 진행 상황과 바로가기. 문체 → 인터뷰 → 소재 카드 → 목차 → 장별 쓰기 → (표지·공개는 다음 업데이트)
export default function BookHome() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [book, setBook] = useState<Book | null>(null);
  const [refs, setRefs] = useState<StyleRef[]>([]);
  const [counts, setCounts] = useState({ answers: 0, materials: 0 });
  const [chapters, setChapters] = useState<ChapterRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        const { data, error: e } = await supabase
          .from('books')
          .select('id,title,genre,one_liner,logline,status,style_ref_ids,style_prompts(title,owner_id)')
          .eq('id', id)
          .single();
        if (e || !data) return setError(e?.message ?? '책을 찾을 수 없습니다.');
        const b = data as unknown as Book;
        const [r, a, m, c] = await Promise.all([
          fetchRefsByIds(b.style_ref_ids ?? []).catch(() => []),
          supabase
            .from('interview_answers')
            .select('id', { count: 'exact', head: true })
            .eq('book_id', id)
            .not('question_id', 'like', 'f-%'),
          supabase.from('materials').select('id', { count: 'exact', head: true }).eq('book_id', id),
          supabase.from('chapters').select('no,title,content,author_retention').eq('book_id', id).order('no'),
        ]);
        setBook(b);
        setRefs(r);
        setCounts({ answers: a.count ?? 0, materials: m.count ?? 0 });
        setChapters((c.data ?? []) as ChapterRow[]);
      })();
    }, [id]),
  );

  if (!book) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const styled = !!book.style_prompts || refs.length > 0;
  const len = (t: string) => t.replace(/\s/g, '').length;
  const written = chapters.filter((c) => c.content.trim()).length;
  const totalChars = chapters.reduce((n, c) => n + len(c.content), 0);
  const authorShare = totalChars
    ? chapters.reduce((n, c) => n + len(c.content) * Number(c.author_retention), 0) / totalChars
    : 1;
  const go = (path: string) => router.push({ pathname: path, params: { id } } as Href);

  const steps = [
    {
      name: '문체',
      done: styled,
      detail: styled
        ? `${book.style_prompts?.owner_id ? '내 프롬프트' : '기본'}${book.style_prompts ? ` · ${book.style_prompts.title}` : ''}${refs.length ? ` · 기법 ${refs.length}명` : ''}`
        : '장르 기본 문체로 진행 중',
      path: '/book/[id]/style',
    },
    { name: '인터뷰', done: counts.answers > 0, detail: `${counts.answers}개 답변`, path: '/book/[id]/interview' },
    { name: '소재 카드', done: counts.materials > 0, detail: `${counts.materials}장`, path: '/book/[id]/materials' },
    {
      name: '목차',
      done: chapters.length > 0,
      detail: chapters.length ? `${written}/${chapters.length}장 씀 · 눌러서 목차 고치기` : '아직 없음 · AI와 함께 짜기',
      path: '/book/[id]/toc',
    },
  ];

  return (
    <Screen>
      <Title sub={genreName(book.genre)}>{book.title}</Title>
      <Card>
        <Text style={type.small}>{book.logline ? '로그라인' : '시작한 한 줄'}</Text>
        <Text style={[type.body, { marginTop: space.xs }]}>{book.logline || book.one_liner}</Text>
      </Card>

      {chapters.some((c) => c.content.trim()) ? (
        <Button
          variant="secondary"
          label="읽기 · 1장부터"
          onPress={() => router.push({ pathname: '/read/[id]/[no]', params: { id, no: '1' } })}
          style={{ marginBottom: space.md }}
        />
      ) : null}

      {steps.map((s, i) => (
        <Pressable key={s.name} onPress={() => go(s.path)} accessibilityRole="button">
          <Card style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[type.heading, { width: 32, color: s.done ? colors.accent : colors.muted }]}>
              {s.done ? '✓' : i + 1}
            </Text>
            <View style={{ flex: 1 }}>
              <Text style={type.label}>{s.name}</Text>
              <Text style={type.small}>{s.detail}</Text>
            </View>
            <Text style={type.small}>›</Text>
          </Card>
        </Pressable>
      ))}

      <Text style={[type.heading, { marginTop: space.lg, marginBottom: space.xs }]}>쓰기</Text>
      <Text style={[type.small, { marginBottom: space.sm }]}>
        {chapters.length
          ? `${written}/${chapters.length}장 · ${totalChars.toLocaleString()}자 · 저자가 쓴 문장 ${Math.round(authorShare * 100)}%`
          : '목차를 저장하면 장별로 쓸 수 있습니다.'}
      </Text>
      {chapters.map((c, i) => (
        <Pressable
          key={c.no}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/book/[id]/write/[no]', params: { id, no: String(c.no) } })}
        >
          <Card>
            <Text style={type.label}>
              {i + 1}{book.genre === 'lyrics' ? '파트' : book.genre === 'poetry' ? '편' : '장'} · {c.title}
            </Text>
            <Text style={type.small}>
              {c.content.trim() ? `${len(c.content).toLocaleString()}자` : '아직 쓰지 않음 · 목차에서 1장씩 쓸 수 있어요'}
            </Text>
          </Card>
        </Pressable>
      ))}
      {!chapters.length ? <Button label="AI와 목차 짜기" onPress={() => go('/book/[id]/toc')} /> : null}

      <Text style={[type.heading, { marginTop: space.lg, marginBottom: space.sm }]}>마무리</Text>
      <Button
        variant="secondary"
        label="표지 만들기"
        onPress={() => go('/book/[id]/cover')}
        disabled={!written}
      />
      <Button
        label={book.status === 'published' ? '공개 상태 보기' : '완성 · 서재에 공개'}
        onPress={() => go('/book/[id]/publish')}
        disabled={!written}
        style={{ marginTop: space.md }}
      />
      {!written ? <Text style={[type.small, { marginTop: space.sm }]}>한 장 이상 쓰면 열립니다.</Text> : null}
    </Screen>
  );
}
