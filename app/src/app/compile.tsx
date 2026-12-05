import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Button, Card, ErrorText, Loading, Screen } from '../components/ui';
import { useAuth } from '../lib/auth';
import { genreName } from '../lib/genres';
import { supabase } from '../lib/supabase';
import { colors, fonts, radius, space, type } from '../lib/theme';

// 여러 작품을 골라 순서를 정하고, 목차 페이지가 있는 한 권으로 묶는다.
// 만드는 책: 1장 '목차' → 작품마다 '제N부' 표지 장 + 그 작품의 장들(차례대로 번호를 다시 매긴다).
type Work = {
  id: string;
  title: string;
  subtitle: string;
  one_liner: string;
  logline: string;
  genre: string;
  status: string;
  cover_style: string;
  cover_primary: string | null;
  cover_secondary: string | null;
  updated_at: string;
};

type ChRow = {
  id: string;
  book_id: string;
  no: number;
  title: string;
  summary: string;
  content: string;
  source: string;
  author_text: string;
};

const STATUS: Record<string, string> = { writing: '쓰는 중', done: '완성', published: '서재에 공개' };
const HEX = /^#[0-9A-Fa-f]{6}$/;

export default function Compile() {
  const { session } = useAuth();
  const [works, setWorks] = useState<Work[] | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [titleTouched, setTitleTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      supabase
        .from('books')
        .select('id,title,subtitle,one_liner,logline,genre,status,cover_style,cover_primary,cover_secondary,updated_at')
        .eq('author_id', session.user.id)
        .order('updated_at', { ascending: false })
        .then(({ data, error: e }) => {
          if (e) setError(e.message);
          else setWorks((data ?? []) as Work[]);
        });
    }, [session]),
  );

  const picked = useMemo(
    () => order.map((id) => works?.find((w) => w.id === id)).filter((w): w is Work => !!w),
    [order, works],
  );

  // 제목을 직접 고치기 전에는 고른 작품으로 자연스러운 기본 제목을 보여 준다.
  useEffect(() => {
    if (titleTouched) return;
    if (!picked.length) return setTitle('');
    setTitle(picked.length === 1 ? picked[0].title : `${picked[0].title} 외 ${picked.length - 1}편`);
  }, [picked, titleTouched]);

  const toggle = (id: string) => {
    setError(null);
    setOrder((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const move = (index: number, dir: -1 | 1) => {
    setOrder((prev) => {
      const next = [...prev];
      const target = index + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const compile = async () => {
    if (!session || busy || !picked.length) return;
    setBusy(true);
    setError(null);
    try {
      // 1) 고른 작품들의 장을 차례대로 읽는다.
      setStep('작품을 모으고 있어요');
      const { data: rawChapters, error: chError } = await supabase
        .from('chapters')
        .select('id,book_id,no,title,summary,content,source,author_text')
        .in('book_id', picked.map((w) => w.id))
        .order('no', { ascending: true });
      if (chError) throw chError;
      const chapters = (rawChapters ?? []) as ChRow[];
      const byBook = new Map<string, ChRow[]>();
      chapters.forEach((c) => byBook.set(c.book_id, [...(byBook.get(c.book_id) ?? []), c]));

      // 2) 합본 책 한 권을 연다(표지는 첫 작품 것을 이어받는다).
      setStep('한 권으로 묶고 있어요');
      const first = picked[0];
      const insertBook: Record<string, unknown> = {
        author_id: session.user.id,
        title: (title.trim() || `${first.title} 외 ${picked.length - 1}편`).slice(0, 80),
        subtitle: `${picked.length}편 합본`,
        genre: first.genre,
        logline: `${picked.map((w) => w.title).join(' · ')} — ${picked.length}편을 한 권으로.`,
        status: 'done',
        visibility: 'private',
        assist_level: 'draft',
      };
      if (first.cover_style) insertBook.cover_style = first.cover_style;
      if (first.cover_primary && HEX.test(first.cover_primary)) insertBook.cover_primary = first.cover_primary;
      if (first.cover_secondary && HEX.test(first.cover_secondary)) insertBook.cover_secondary = first.cover_secondary;

      const { data: book, error: bookError } = await supabase.from('books').insert(insertBook).select('id').single();
      if (bookError || !book) throw new Error(bookError?.message ?? '합본 책을 열지 못했어요.');

      // 3) 목차 장 → 작품마다 표지 장 + 그 작품의 장들. 번호는 1부터 다시 매긴다.
      let no = 1;
      const tocLines: string[] = [];
      const planned: { title: string; summary: string; content: string; source: string; author_text: string; from?: ChRow }[] = [];

      picked.forEach((w, i) => {
        const list = byBook.get(w.id) ?? [];
        const partNo = i + 1;
        tocLines.push(`${partNo}부. ${w.title}`);
        list.forEach((c, j) => {
          // 표지 장(no+1) 다음부터 1장씩
          tocLines.push(`   ${no + 2 + j}장. ${c.title}`);
        });
        planned.push({
          title: `제${partNo}부 · ${w.title}`,
          summary: w.subtitle || '',
          content: w.logline || w.one_liner || '',
          source: 'author',
          author_text: '',
        });
        list.forEach((c) => {
          planned.push({
            title: c.title,
            summary: c.summary,
            content: c.content,
            source: c.source ?? 'author',
            author_text: c.author_text ?? '',
            from: c,
          });
        });
        no += 1 + list.length;
      });

      const tocContent = [`이 책은 서로 다른 ${picked.length}편을 한 권으로 묶은 합본입니다.`, '', ...tocLines].join('\n');

      type PlannedRow = { title: string; summary: string; content: string; source: string; author_text: string; from?: ChRow };
      const rows: PlannedRow[] = [
        { title: '목차', summary: `${picked.length}편 합본`, content: tocContent, source: 'author', author_text: '' },
        ...planned,
      ];

      const newChapterIds: { id: string; from?: ChRow }[] = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const { data: row, error: e } = await supabase
          .from('chapters')
          .insert({
            book_id: book.id,
            no: i + 1,
            title: r.title,
            summary: r.summary,
            content: r.content,
            source: r.source,
            author_text: r.author_text,
          })
          .select('id')
          .single();
        if (e || !row) throw new Error(e?.message ?? '장을 옮기지 못했어요.');
        newChapterIds.push({ id: row.id, from: r.from });
        setStep(`장을 옮기고 있어요 (${i + 1}/${rows.length})`);
      }

      // 4) AI가 쓴 장은 그 기록도 함께 옮긴다(저자 문장 비율이 원래 장과 같게 계산되도록).
      setStep('저자 문장 비율을 다시 계산하고 있어요');
      const fromIds = newChapterIds.filter((c) => c.from).map((c) => c.from!.id);
      if (fromIds.length) {
        const { data: gens } = await supabase
          .from('ai_generations')
          .select('chapter_id,mode,genre,model,prompt_snapshot,input_text,output_text')
          .in('chapter_id', fromIds)
          .in('mode', ['coach', 'continue', 'polish', 'draft']);
        const copyRows = (gens ?? []).flatMap((g) => {
          const target = newChapterIds.find((c) => c.from?.id === g.chapter_id);
          if (!target) return [];
          return [
            {
              user_id: session.user.id,
              book_id: book.id,
              chapter_id: target.id,
              genre: g.genre,
              mode: g.mode,
              prompt_snapshot: g.prompt_snapshot,
              input_text: g.input_text,
              output_text: g.output_text,
              model: g.model,
            },
          ];
        });
        if (copyRows.length) {
          const { error: genError } = await supabase.from('ai_generations').insert(copyRows);
          if (genError) {
            // 기록을 못 옮겨도 합본은 만든다(이 경우 비율은 서버가 새로 계산한다).
            console.warn('compile: ai 기록 복사 실패', genError.message);
          } else {
            // 본문을 같은 값으로 한 번 더 쓰면 서버(0017 트리거)가 비율을 다시 계산한다.
            for (const c of newChapterIds.filter((x) => x.from)) {
              await supabase.from('chapters').update({ content: c.from!.content }).eq('id', c.id);
            }
          }
        }
      }

      router.replace({ pathname: '/read/[id]/[no]', params: { id: book.id, no: '1' } });
    } catch (e) {
      setBusy(false);
      setStep('');
      setError(e instanceof Error ? e.message : '합본을 만들지 못했어요. 다시 한 번 눌러 주세요.');
    }
  };

  if (!works) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  if (busy) {
    return (
      <Screen>
        <Text style={[type.brand, { marginBottom: space.sm }]}>GLOW · 글로</Text>
        <Text style={type.title}>한 권으로 묶고 있어요</Text>
        <Text style={[type.small, { marginTop: space.sm }]}>{step || '준비하고 있어요'}</Text>
        <View style={{ marginTop: space.xl }}>
          {picked.map((w, i) => (
            <Text key={w.id} style={[type.body, { marginBottom: space.xs }]}>
              제{i + 1}부 · {w.title}
            </Text>
          ))}
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <Text style={[type.brand, { marginBottom: space.sm }]}>GLOW · 글로</Text>
      <Text style={type.title}>여러 작품 묶어 책 만들기</Text>
      <Text style={[type.small, { marginTop: space.sm }]}>
        묶을 작품을 차례로 고르고, ↑ ↓ 로 순서를 정하세요. 목차 페이지가 있는 한 권이 나옵니다.
      </Text>

      {works.length === 0 ? (
        <Card style={{ marginTop: space.lg }}>
          <Text style={type.body}>아직 묶을 작품이 없습니다.</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>‘만들기’ 탭에서 한 편을 먼저 만들어 주세요.</Text>
        </Card>
      ) : null}

      {/* 고른 순서 */}
      {picked.length ? (
        <>
          <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.lg, marginBottom: space.sm }]}>
            고른 순서 · {picked.length}편
          </Text>
          {picked.map((w, i) => (
            <Card key={w.id} style={{ borderColor: colors.accent, marginBottom: space.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flex: 1, paddingRight: space.sm }}>
                  <Text style={[type.small, { color: colors.accent }]}>{i + 1}번째</Text>
                  <Text style={[type.heading, { marginTop: 2 }]} numberOfLines={2}>
                    {w.title}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="위로"
                    onPress={() => move(i, -1)}
                    hitSlop={8}
                    style={{ paddingHorizontal: space.sm, paddingVertical: space.xs }}
                  >
                    <Text style={{ fontFamily: fonts.sansBold, fontSize: 16, color: i === 0 ? colors.line : colors.ink }}>↑</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="아래로"
                    onPress={() => move(i, 1)}
                    hitSlop={8}
                    style={{ paddingHorizontal: space.sm, paddingVertical: space.xs }}
                  >
                    <Text
                      style={{
                        fontFamily: fonts.sansBold,
                        fontSize: 16,
                        color: i === picked.length - 1 ? colors.line : colors.ink,
                      }}
                    >
                      ↓
                    </Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel="빼기" onPress={() => toggle(w.id)} hitSlop={8} style={{ paddingHorizontal: space.sm }}>
                    <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.muted }}>빼기</Text>
                  </Pressable>
                </View>
              </View>
            </Card>
          ))}

          <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.lg, marginBottom: space.sm }]}>합본 책 제목</Text>
          <View
            style={{
              backgroundColor: colors.white,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: radius.md,
              paddingHorizontal: space.md,
              paddingVertical: space.sm,
              marginBottom: space.md,
            }}
          >
            <TextInput
              value={title}
              onChangeText={(v) => {
                setTitle(v);
                setTitleTouched(true);
              }}
              placeholder="예) 스무 살의 방 외 3편"
              placeholderTextColor={colors.muted}
              maxLength={80}
              style={{ minHeight: 44, fontFamily: fonts.sans, fontSize: 15, color: colors.ink }}
            />
          </View>

          <ErrorText message={error} />
          <Button label="목차 만들고 한 권으로 묶기" onPress={compile} disabled={busy} />
        </>
      ) : null}

      {/* 작품 고르기 */}
      <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.xl, marginBottom: space.sm }]}>
        내 작품 {works.length}편
      </Text>
      {works.map((w) => {
        const on = order.includes(w.id);
        const orderNo = order.indexOf(w.id) + 1;
        return (
          <Pressable key={w.id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => toggle(w.id)}>
            <Card style={on ? { borderColor: colors.accent, backgroundColor: colors.tint } : undefined}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 13,
                    borderWidth: 1,
                    borderColor: on ? colors.accent : colors.line,
                    backgroundColor: on ? colors.accent : colors.white,
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginRight: space.md,
                  }}
                >
                  <Text style={{ fontFamily: fonts.sansBold, fontSize: 12, color: on ? colors.white : colors.line }}>
                    {on ? orderNo : '+'}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={type.small}>
                    {genreName(w.genre)} · {STATUS[w.status] ?? w.status}
                  </Text>
                  <Text style={[type.label, { marginTop: 2 }]} numberOfLines={2}>
                    {w.title}
                  </Text>
                </View>
              </View>
            </Card>
          </Pressable>
        );
      })}

      {!picked.length && works.length ? (
        <Text style={[type.small, { marginTop: space.md }]}>작품을 누르면 묶을 순서대로 담깁니다.</Text>
      ) : null}
    </Screen>
  );
}
