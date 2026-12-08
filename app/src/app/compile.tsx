import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Button, Card, ErrorText, Loading, Screen } from '../components/ui';
import { useAuth } from '../lib/auth';
import { genreName } from '../lib/genres';
import { normalizeManuscript } from '../lib/manuscript';
import { supabase } from '../lib/supabase';
import { colors, fonts, radius, space, type } from '../lib/theme';

// 소스를 모아 한 권으로 묶는다. 순서: 고르기 → 파트(1부·2부) 나누기 → 목차 확인 → 묶기.
// 만드는 책: 1장 '목차' → 파트마다 '제N부' 표지 장 → 그 파트에 담은 작품의 장들(번호를 1부터 다시 매긴다).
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

// 한 부(part)에 담긴 작품 id들. 순서가 곧 책의 순서다.
type Part = { key: string; title: string; pieces: string[] };

const STATUS: Record<string, string> = { writing: '쓰는 중', done: '완성', published: '서재에 공개' };
const HEX = /^#[0-9A-Fa-f]{6}$/;
const PART_SUFFIX = ['시작', '전환', '마무리'];
const defaultPartTitle = (index: number) =>
  `제${index + 1}부${PART_SUFFIX[index] ? ` · ${PART_SUFFIX[index]}` : ''}`;
// 종이책 한 쪽에 들어가는 글자 수(대략). 100쪽이면 책 한 권 두께가 된다.
const CHARS_PER_PAGE = 800;

export default function Compile() {
  const { session } = useAuth();
  const [works, setWorks] = useState<Work[] | null>(null);
  const [chapters, setChapters] = useState<ChRow[]>([]);
  const [parts, setParts] = useState<Part[]>([{ key: 'part-1', title: defaultPartTitle(0), pieces: [] }]);
  const [title, setTitle] = useState('');
  const [titleTouched, setTitleTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  const [error, setError] = useState<string | null>(null);
  const partSeq = useRef(1);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      let alive = true;
      (async () => {
        const { data, error: e } = await supabase
          .from('books')
          .select('id,title,subtitle,one_liner,logline,genre,status,cover_style,cover_primary,cover_secondary,updated_at')
          .eq('author_id', session.user.id)
          .order('updated_at', { ascending: false });
        if (!alive) return;
        if (e) return setError(e.message);
        const list = (data ?? []) as Work[];
        setWorks(list);
        // 글자수·쪽수를 미리 보여 주려면 장 본문의 길이를 알아야 한다(제목과 본문만 가볍게 읽는다).
        if (list.length) {
          const { data: chs } = await supabase
            .from('chapters')
            .select('id,book_id,no,title,summary,content,source,author_text')
            .in('book_id', list.map((w) => w.id))
            .order('no', { ascending: true });
          if (alive) setChapters((chs ?? []) as ChRow[]);
        } else {
          setChapters([]);
        }
      })();
      return () => {
        alive = false;
      };
    }, [session]),
  );

  const workById = useMemo(() => new Map((works ?? []).map((w) => [w.id, w])), [works]);

  const byBook = useMemo(() => {
    const map = new Map<string, ChRow[]>();
    chapters.forEach((c) => map.set(c.book_id, [...(map.get(c.book_id) ?? []), c]));
    return map;
  }, [chapters]);

  const charsOf = useCallback(
    (id: string) => (byBook.get(id) ?? []).reduce((sum, c) => sum + (c.content ?? '').length, 0),
    [byBook],
  );
  const writtenOf = useCallback(
    (id: string) => (byBook.get(id) ?? []).filter((c) => (c.content ?? '').trim()).length,
    [byBook],
  );

  // 담은 순서(부 → 작품)를 한 줄로 편다.
  const pickedIds = useMemo(() => parts.flatMap((p) => p.pieces), [parts]);
  const picked = useMemo(
    () => pickedIds.map((id) => workById.get(id)).filter((w): w is Work => !!w),
    [pickedIds, workById],
  );
  const totalChars = useMemo(() => pickedIds.reduce((sum, id) => sum + charsOf(id), 0), [pickedIds, charsOf]);
  const pages = totalChars ? Math.max(1, Math.round(totalChars / CHARS_PER_PAGE)) : 0;
  const activeParts = useMemo(() => parts.filter((p) => p.pieces.length > 0), [parts]);

  // 제목을 직접 고치기 전에는 고른 작품으로 자연스러운 기본 제목을 보여 준다.
  useEffect(() => {
    if (titleTouched) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!picked.length) return setTitle('');
    setTitle(picked.length === 1 ? picked[0].title : `${picked[0].title} 외 ${picked.length - 1}편`);
  }, [picked, titleTouched]);

  const toggle = (id: string) => {
    setError(null);
    setParts((prev) => {
      if (prev.some((p) => p.pieces.includes(id))) {
        return prev.map((p) => ({ ...p, pieces: p.pieces.filter((x) => x !== id) }));
      }
      // 새로 담는 작품은 마지막 부 끝에 붙는다(부를 나눠 두었다면 그 부로 들어간다).
      const copy = prev.map((p) => ({ ...p, pieces: [...p.pieces] }));
      const last = copy[copy.length - 1];
      last.pieces.push(id);
      return copy;
    });
  };

  const addPart = () => {
    setParts((prev) => {
      partSeq.current += 1;
      return [...prev, { key: `part-${partSeq.current}`, title: defaultPartTitle(prev.length), pieces: [] }];
    });
  };

  const removePart = (partIndex: number) => {
    setParts((prev) => {
      if (prev.length <= 1) return prev;
      const copy = prev.map((p) => ({ ...p, pieces: [...p.pieces] }));
      const [gone] = copy.splice(partIndex, 1);
      // 부를 없애도 작품은 잃지 않는다: 앞 부 끝으로 옮긴다(맨 앞 부였으면 다음 부 앞으로).
      const target = copy[Math.max(0, partIndex - 1)];
      if (partIndex === 0) target.pieces.unshift(...gone.pieces);
      else target.pieces.push(...gone.pieces);
      return copy;
    });
  };

  // ↑ ↓: 같은 부 안에서 자리를 바꾸고, 부의 끝에서는 옆 부로 넘어간다.
  const move = (partIndex: number, index: number, dir: -1 | 1) => {
    setParts((prev) => {
      const copy = prev.map((p) => ({ ...p, pieces: [...p.pieces] }));
      const part = copy[partIndex];
      const target = index + dir;
      if (target < 0) {
        if (partIndex === 0) return prev;
        const [moved] = part.pieces.splice(index, 1);
        copy[partIndex - 1].pieces.push(moved);
        return copy;
      }
      if (target >= part.pieces.length) {
        if (partIndex === copy.length - 1) return prev;
        const [moved] = part.pieces.splice(index, 1);
        copy[partIndex + 1].pieces.unshift(moved);
        return copy;
      }
      [part.pieces[index], part.pieces[target]] = [part.pieces[target], part.pieces[index]];
      return copy;
    });
  };

  // 실시간 목차: 실제로 만들어질 장 번호 그대로 보여 준다(1장 목차 → 부 표지 → 작품의 장들).
  const preview = useMemo(() => {
    const rows: { key: string; no: number; label: string; part: boolean; note?: string }[] = [];
    let no = 1;
    rows.push({ key: 'toc', no, label: '목차', part: false, note: '한 장' });
    activeParts.forEach((part, pi) => {
      no += 1;
      rows.push({ key: `part-${part.key}`, no, label: part.title || defaultPartTitle(pi), part: true });
      part.pieces.forEach((id) => {
        const w = workById.get(id);
        if (!w) return;
        const n = writtenOf(id);
        rows.push({ key: `w-${id}`, no, label: w.title, part: false, note: n ? `${n}장` : '비어 있음' });
        no += Math.max(1, n);
      });
    });
    return { rows, total: no };
  }, [activeParts, workById, writtenOf]);

  const compile = async () => {
    if (!session || busy || !picked.length || !activeParts.length) return;
    setBusy(true);
    setError(null);
    try {
      // 1) 담은 작품들의 장을 차례대로 읽는다.
      setStep('작품을 모으고 있어요');
      const { data: rawChapters, error: chError } = await supabase
        .from('chapters')
        .select('id,book_id,no,title,summary,content,source,author_text')
        .in('book_id', picked.map((w) => w.id))
        .order('no', { ascending: true });
      if (chError) throw chError;
      const rowsByBook = new Map<string, ChRow[]>();
      ((rawChapters ?? []) as ChRow[]).forEach((c) =>
        rowsByBook.set(c.book_id, [...(rowsByBook.get(c.book_id) ?? []), c]),
      );

      // 2) 합본 책 한 권을 연다(표지는 첫 작품 것을 이어받고, 필요하면 묶은 뒤에 한 번만 고친다).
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

      // 3) 장 순서 짜기: 목차 → 부 표지 → 부에 담은 작품의 장들. 번호는 1부터 다시 매긴다.
      type PlannedRow = { title: string; summary: string; content: string; source: string; author_text: string; from?: ChRow };
      const planned: PlannedRow[] = [];
      const tocLines: string[] = [];
      let no = 2; // 1장은 목차

      activeParts.forEach((part, pi) => {
        const partTitle = part.title.trim() || defaultPartTitle(pi);
        const partWorks = part.pieces.map((id) => workById.get(id)).filter((w): w is Work => !!w);
        tocLines.push('');
        tocLines.push(`${no}장. ${partTitle}`);
        planned.push({
          title: partTitle,
          summary: partWorks.map((w) => w.title).join(' · '),
          content: [
            `이 부에는 ${partWorks.length}편이 담겨 있습니다.`,
            '',
            ...partWorks.map((w, i) => `${i + 1}. ${w.title}${w.subtitle ? ` — ${w.subtitle}` : ''}`),
          ].join('\n'),
          source: 'author',
          author_text: '',
        });
        no += 1;

        part.pieces.forEach((id) => {
          const w = workById.get(id);
          if (!w) return;
          const list = (rowsByBook.get(id) ?? []).filter((c) => (c.content ?? '').trim());
          tocLines.push(`   ${no}장. ${w.title}`);
          list.forEach((c) => {
            planned.push({
              title: c.title,
              summary: c.summary,
              // 문단 간격을 한 가지 규칙으로 맞춘다(읽기 화면·PDF·EPUB과 같은 규칙).
              content: normalizeManuscript(c.content, w.genre),
              source: c.source ?? 'author',
              author_text: c.author_text ?? '',
              from: c,
            });
            no += 1;
          });
          // 장이 하나도 없는 작품은 제목만이라도 한 장으로 남긴다(빈 채로 사라지지 않게).
          if (!list.length) {
            planned.push({ title: w.title, summary: w.subtitle ?? '', content: w.logline || w.one_liner || '', source: 'author', author_text: '' });
            no += 1;
          }
        });
      });

      const tocContent = [
        `이 책은 서로 다른 ${picked.length}편을 한 권으로 묶은 합본입니다.`,
        ...tocLines,
      ].join('\n');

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
          {activeParts.map((p, i) => (
            <View key={p.key} style={{ marginBottom: space.md }}>
              <Text style={[type.label, { fontFamily: fonts.sansBold }]}>{p.title || defaultPartTitle(i)}</Text>
              {p.pieces.map((id) => {
                const w = workById.get(id);
                return w ? (
                  <Text key={id} style={[type.small, { marginTop: 2 }]}>
                    · {w.title}
                  </Text>
                ) : null;
              })}
            </View>
          ))}
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <Text style={[type.brand, { marginBottom: space.sm }]}>GLOW · 글로</Text>
      <Text style={type.title}>소스 묶어 책 만들기</Text>
      <Text style={[type.small, { marginTop: space.sm }]}>
        만든 글은 소스입니다. 담고, 부로 나누고, 목차를 확인한 뒤 한 권으로 묶으세요. 표지는 묶은 뒤에 한 번만 잡으면 됩니다.
      </Text>

      {/* 지금 책이 얼마나 커졌는지 — 고를 때마다 바로 바뀐다 */}
      <Card style={{ marginTop: space.lg, backgroundColor: colors.tint, borderColor: colors.tint }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <View>
            <Text style={[type.small, { color: colors.ink }]}>지금 이 책</Text>
            <Text style={{ fontFamily: fonts.serif, fontSize: 26, color: colors.ink, marginTop: 2 }}>
              약 {pages}쪽
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={[type.small, { color: colors.ink }]}>{picked.length}편 · {activeParts.length}부</Text>
            <Text style={[type.small, { marginTop: 2 }]}>총 {totalChars.toLocaleString()}자</Text>
          </View>
        </View>
        <Text style={[type.small, { marginTop: space.xs }]}>
          {pages === 0
            ? '작품을 담으면 쪽수가 여기에 바로 나옵니다.'
            : pages < 100
              ? `100쪽까지 ${100 - pages}쪽 남았습니다 (1쪽 ≈ ${CHARS_PER_PAGE}자)`
              : '100쪽을 넘었습니다. 한 권 분량이 되었어요.'}
        </Text>
      </Card>

      {works.length === 0 ? (
        <Card style={{ marginTop: space.lg }}>
          <Text style={type.body}>아직 묶을 작품이 없습니다.</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>‘만들기’ 탭에서 한 편을 먼저 만들어 주세요.</Text>
        </Card>
      ) : null}

      {/* 부(part)별로 담기 */}
      {picked.length ? (
        <>
          <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.xl, marginBottom: space.sm }]}>
            부 나누기 · {picked.length}편
          </Text>
          {parts.map((part, pi) => (
            <View
              key={part.key}
              style={{
                borderWidth: 1,
                borderColor: part.pieces.length ? colors.line : colors.line,
                borderRadius: radius.lg,
                backgroundColor: colors.white,
                padding: space.md,
                marginBottom: space.sm,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <TextInput
                  value={part.title}
                  onChangeText={(v) => setParts((prev) => prev.map((p) => (p.key === part.key ? { ...p, title: v } : p)))}
                  placeholder={`제${pi + 1}부 · 제목`}
                  placeholderTextColor={colors.muted}
                  maxLength={30}
                  style={{
                    flex: 1,
                    fontFamily: fonts.sansBold,
                    fontSize: 15,
                    color: colors.ink,
                    paddingVertical: 6,
                  }}
                />
                <Text style={[type.small, { marginLeft: space.sm }]}>{part.pieces.length}편</Text>
                {parts.length > 1 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="이 부 없애기"
                    onPress={() => removePart(pi)}
                    hitSlop={8}
                    style={{ paddingHorizontal: space.sm, paddingVertical: 4 }}
                  >
                    <Text style={[type.small, { color: colors.muted }]}>부 없애기</Text>
                  </Pressable>
                ) : null}
              </View>

              {part.pieces.length === 0 ? (
                <Text style={[type.small, { marginTop: space.xs }]}>
                  아래 작품을 누르면 이 부에 담깁니다.
                </Text>
              ) : (
                part.pieces.map((id, index) => {
                  const w = workById.get(id);
                  if (!w) return null;
                  return (
                    <View
                      key={id}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginTop: space.sm,
                        paddingTop: space.sm,
                        borderTopWidth: 1,
                        borderTopColor: colors.line,
                      }}
                    >
                      <View style={{ flex: 1, paddingRight: space.sm }}>
                        <Text style={type.label} numberOfLines={1}>
                          {w.title}
                        </Text>
                        <Text style={[type.small, { marginTop: 2 }]}>
                          {genreName(w.genre)} · {charsOf(id).toLocaleString()}자
                          {writtenOf(id) ? ` · ${writtenOf(id)}장` : ' · 아직 빈 소스'}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="위로"
                          onPress={() => move(pi, index, -1)}
                          hitSlop={8}
                          style={{ paddingHorizontal: space.sm, paddingVertical: space.xs }}
                        >
                          <Text style={{ fontFamily: fonts.sansBold, fontSize: 16, color: pi === 0 && index === 0 ? colors.line : colors.ink }}>↑</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="아래로"
                          onPress={() => move(pi, index, 1)}
                          hitSlop={8}
                          style={{ paddingHorizontal: space.sm, paddingVertical: space.xs }}
                        >
                          <Text
                            style={{
                              fontFamily: fonts.sansBold,
                              fontSize: 16,
                              color: pi === parts.length - 1 && index === part.pieces.length - 1 ? colors.line : colors.ink,
                            }}
                          >
                            ↓
                          </Text>
                        </Pressable>
                        <Pressable accessibilityRole="button" accessibilityLabel="빼기" onPress={() => toggle(id)} hitSlop={8} style={{ paddingHorizontal: space.sm }}>
                          <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.muted }}>빼기</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          ))}
          <Pressable
            accessibilityRole="button"
            onPress={addPart}
            style={({ pressed }) => ({
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: colors.line,
              borderRadius: radius.md,
              paddingVertical: space.md,
              alignItems: 'center',
              marginBottom: space.md,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14, color: colors.ink }}>＋ 새 파트 나누기</Text>
          </Pressable>

          <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.md, marginBottom: space.sm }]}>합본 책 제목</Text>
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
              style={{ minHeight: 44, paddingVertical: 8, fontFamily: fonts.sans, fontSize: 15, lineHeight: 21, color: colors.ink, textAlignVertical: 'center' }}
            />
          </View>

          {/* 실시간 목차 미리보기 */}
          <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.sm, marginBottom: space.sm }]}>
            목차 미리보기 · 총 {preview.total}장
          </Text>
          <Card style={{ marginBottom: space.md }}>
            {preview.rows.map((r) => (
              <View
                key={r.key}
                style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.xs, paddingLeft: r.part ? 0 : space.md }}
              >
                <Text style={[type.small, { width: 42, color: r.part ? colors.accent : colors.muted }]}>{r.no}장</Text>
                <Text
                  numberOfLines={1}
                  style={[
                    r.part ? { fontFamily: fonts.sansBold, fontSize: 14, color: colors.accent } : type.small,
                    { flex: 1, color: r.part ? colors.accent : colors.ink },
                  ]}
                >
                  {r.label}
                </Text>
                {r.note ? <Text style={[type.small, { marginLeft: space.sm }]}>{r.note}</Text> : null}
              </View>
            ))}
          </Card>

          <ErrorText message={error} />
          <Button label="목차 만들고 한 권으로 묶기" onPress={compile} disabled={busy || !activeParts.length} />
          <Text style={[type.small, { marginTop: space.sm, textAlign: 'center' }]}>
            묶으면 1장 목차와 부 표지가 함께 들어간 한 권이 열립니다.
          </Text>
        </>
      ) : null}

      {/* 소스 고르기 */}
      <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.xl, marginBottom: space.sm }]}>
        내 소스 {works.length}편
      </Text>
      {works.map((w) => {
        const on = pickedIds.includes(w.id);
        const orderNo = pickedIds.indexOf(w.id) + 1;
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
                    {genreName(w.genre)} · {STATUS[w.status] ?? w.status} · {charsOf(w.id).toLocaleString()}자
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
        <Text style={[type.small, { marginTop: space.md }]}>작품을 누르면 마지막 부 끝에 담깁니다.</Text>
      ) : null}
    </Screen>
  );
}
