import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from 'react-native';
import { BookStepBar } from '../../../components/BookStepBar';
import RevisionSheet, { QUICK_REVISIONS } from '../../../components/RevisionSheet';
import { Button, Card, ErrorText, Loading, Screen } from '../../../components/ui';
import { planToc, writeChapter } from '../../../lib/ai';
import { genreName } from '../../../lib/genres';
import { unitOf } from '../../../lib/lengths';
import { supabase } from '../../../lib/supabase';
import { colors, fonts, radius, space, type } from '../../../lib/theme';

// 목차 설계(① 쓰기) — 긴 글은 본문보다 목차가 먼저다.
// AI가 장 제목·줄거리만 짜고, 저자가 고치고 순서를 바꾼 뒤, 1장씩 쓴다.
// 여기서 쓰는 장은 앞 장의 문체를 그대로 이어받는다(서버가 문체 지문을 뽑는다).

type Book = {
  id: string;
  title: string;
  subtitle: string | null;
  logline: string | null;
  one_liner: string;
  genre: string;
  status: string;
  voice_profile: { style_brief?: string } | null;
};
type Row = { key: string; id?: string; no: number; title: string; summary: string; content: string };

const chars = (t: string) => t.replace(/\s/g, '').length;

// 아래쪽 보조 동작은 테두리 없는 글자 단추로 둔다(화면마다 주 단추는 하나).
function LinkButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} onPress={onPress} disabled={disabled} hitSlop={6}>
      <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: disabled ? colors.line : colors.muted }}>{label}</Text>
    </Pressable>
  );
}

export default function TocDesign() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const bookId = String(id);
  const [book, setBook] = useState<Book | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [replanning, setReplanning] = useState(false);
  const [askReplan, setAskReplan] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [writingKey, setWritingKey] = useState<string | null>(null);
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null);
  // 한 장을 마치면 뜨는 카드: "N장 완료! 다음 N+1장도 이어서 써 볼까요?"
  const [justDone, setJustDone] = useState<{
    no: number; title: string; nextNo: number | null; nextTitle: string; written: number; total: number;
  } | null>(null);
  // 방금 쓴 부분 다듬기
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [revisionSeed, setRevisionSeed] = useState<string | undefined>(undefined);
  const [revisionNote, setRevisionNote] = useState('');
  const seq = useRef(0);

  const load = useCallback(async () => {
    const [{ data: b, error: be }, { data: ch, error: ce }] = await Promise.all([
      supabase
        .from('books')
        .select('id,title,subtitle,logline,one_liner,genre,status,voice_profile')
        .eq('id', bookId)
        .single(),
      supabase.from('chapters').select('id,no,title,summary,content').eq('book_id', bookId).order('no'),
    ]);
    if (be || !b) {
      setError(be?.message ?? '책을 찾을 수 없습니다.');
      return;
    }
    if (ce) {
      setError(ce.message);
      return;
    }
    const bk = b as unknown as Book;
    setBook(bk);
    setTitle(bk.title);
    setSubtitle(bk.subtitle ?? '');
    setRows(
      ((ch ?? []) as { id: string; no: number; title: string; summary: string; content: string }[]).map((c) => ({
        key: c.id,
        id: c.id,
        no: c.no,
        title: c.title,
        summary: c.summary ?? '',
        content: c.content ?? '',
      })),
    );
  }, [bookId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const unit = book ? unitOf(book.genre) : '장';
  const written = rows.filter((r) => r.content.trim()).length;
  const allWritten = rows.length > 0 && written === rows.length;

  // 목차(제목·순서·줄거리)를 저장한다. 본문은 건드리지 않는다.
  // 저장한 목록을 돌려준다(저장 직후 쓰기는 이 목록의 번호를 써야 어긋나지 않는다).
  const persist = async (list: Row[] = rows, meta: { title?: string; subtitle?: string } = {}): Promise<Row[] | null> => {
    if (!book) return null;
    setSaving(true);
    setError(null);
    try {
      const { error: be } = await supabase
        .from('books')
        .update({ title: (meta.title ?? title).trim().slice(0, 80) || book.title, subtitle: (meta.subtitle ?? subtitle).trim().slice(0, 120) })
        .eq('id', book.id);
      if (be) throw new Error(be.message);

      // 번호가 겹치지 않도록 먼저 임시 번호로 물러 놓고, 그다음 1..N으로 매긴다.
      for (let i = 0; i < list.length; i++) {
        const row = list[i];
        if (!row.id) continue;
        const { error } = await supabase.from('chapters').update({ no: 900 + i }).eq('id', row.id);
        if (error) throw new Error(error.message);
      }
      const next: Row[] = [];
      for (let i = 0; i < list.length; i++) {
        const row = list[i];
        const payload = { no: i + 1, title: row.title.trim().slice(0, 80) || `${i + 1}${unit}`, summary: row.summary.trim().slice(0, 200) };
        if (row.id) {
          const { error } = await supabase.from('chapters').update(payload).eq('id', row.id);
          if (error) throw new Error(error.message);
          next.push({ ...row, ...payload, key: row.key });
        } else {
          const { data, error } = await supabase
            .from('chapters')
            .insert({ book_id: book.id, ...payload, content: '', source: 'author' })
            .select('id')
            .single();
          if (error || !data) throw new Error(error?.message ?? '장을 추가하지 못했어요.');
          next.push({ ...row, ...payload, id: data.id as string });
        }
      }
      // 지운 장은 본문이 없는 것만 지운다(쓴 글이 딸린 장은 실수로 지우지 않는다).
      const keep = new Set(list.map((r) => r.id));
      const gone = rows.filter((r) => r.id && !keep.has(r.id));
      for (const r of gone) {
        if (r.content.trim()) continue;
        await supabase.from('chapters').delete().eq('id', r.id!);
      }
      setRows(next);
      return next;
    } catch (e) {
      setError(e instanceof Error ? e.message : '목차를 저장하지 못했어요.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const edit = (key: string, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const move = (index: number, dir: -1 | 1) => {
    setRows((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy.map((r, i) => ({ ...r, no: i + 1 }));
    });
  };

  const remove = (key: string) => {
    const row = rows.find((r) => r.key === key);
    if (!row) return;
    if (row.content.trim()) {
      Alert.alert('이미 쓴 장이에요', '본문이 있는 장은 여기서 지우지 않습니다. 그대로 두고 순서만 바꿔 보세요.');
      return;
    }
    const next = rows.filter((r) => r.key !== key).map((r, i) => ({ ...r, no: i + 1 }));
    setRows(next);
    if (row.id) supabase.from('chapters').delete().eq('id', row.id).then(() => {});
  };

  const add = () => {
    seq.current += 1;
    setRows((prev) => [
      ...prev,
      { key: `new-${seq.current}`, no: prev.length + 1, title: '', summary: '', content: '' },
    ]);
  };

  const replan = async () => {
    if (!book || replanning || saving) return;
    if (written > 0 && !feedback.trim()) {
      Alert.alert('이미 쓴 장이 있어요', '지금까지 쓴 장은 그대로 두고, 빈 장의 제목·줄거리만 새로 짭니다. 계속할까요?');
    }
    setReplanning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await planToc(bookId, book.one_liner, book.genre, {
        chapterCount: rows.length || 4,
        stylePrompt: book.voice_profile?.style_brief ?? '',
        feedback: feedback.trim(),
      });
      if ((res as unknown as { error?: string }).error) throw new Error((res as unknown as { error: string }).error);
      setFeedback('');
      await load();
      setNotice(res.notice ?? `목차 ${res.chapters.length}${unit}를 새로 짰어요.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : '목차를 다시 짜지 못했어요.');
    } finally {
      setReplanning(false);
    }
  };

  const writeOne = async (row: Row, announce = true): Promise<boolean> => {
    if (!book) return false;
    const key = row.key;
    setWritingKey(key);
    setError(null);
    setJustDone(null);
    try {
      const res = await writeChapter(bookId, row.no, { stylePrompt: book.voice_profile?.style_brief });
      if (res.chapter && res.chapter.content.trim()) {
        edit(key, { content: res.chapter.content, title: row.title || res.chapter.title });
        if (res.notice) setNotice(res.notice);
        if (announce) {
          const next = rows.find((r) => r.no !== row.no && !r.content.trim() && r.no > row.no)
            ?? rows.find((r) => r.no !== row.no && !r.content.trim())
            ?? null;
          setJustDone({
            no: row.no,
            title: row.title || res.chapter.title,
            nextNo: next?.no ?? null,
            nextTitle: next?.title ?? res.next_title ?? '',
            written: res.written,
            total: res.total,
          });
        }
        return true;
      }
      setNotice(res.notice ?? '이 장을 쓰지 못했어요. 잠시 후 다시 눌러 주세요.');
      return false;
    } catch (e) {
      setError(e instanceof Error ? e.message : '이 장을 쓰지 못했어요.');
      return false;
    } finally {
      setWritingKey(null);
    }
  };

  const writeNext = async () => {
    const next = rows.find((r) => !r.content.trim());
    if (!next) return;
    if (saving) return;
    const saved = await persist();
    if (!saved) return;
    const target = saved.find((r) => r.key === next.key) ?? next;
    await writeOne(target);
  };

  const writeAll = async () => {
    const empty = rows.filter((r) => !r.content.trim());
    if (!empty.length) return writeNext();
    if (saving) return;
    const saved = await persist();
    if (!saved) return;
    const queue = saved.filter((r) => !r.content.trim());
    setBatch({ done: 0, total: queue.length });
    for (let i = 0; i < queue.length; i++) {
      setBatch({ done: i, total: queue.length });
      const ok = await writeOne(queue[i], false);
      if (!ok) break;
      // 무료 등급 모델이 연속 호출에 429를 내지 않도록 잠깐 쉰다.
      await new Promise((r) => setTimeout(r, 1200));
    }
    setBatch(null);
  };

  // 오늘 여기까지: 목표 장수와 진행률을 저장하고 서재로.
  const finishForToday = async () => {
    if (saving) return;
    const saved = await persist();
    if (!saved) return;
    await supabase.from('books').update({ goal_chapters: saved.length }).eq('id', bookId);
    setJustDone(null);
    router.replace('/(tabs)/shelf');
  };

  const writeNextFromCard = async () => {
    if (!justDone?.nextNo || saving) return;
    const saved = await persist();
    if (!saved) return;
    const target = saved.find((r) => r.no === justDone.nextNo && !r.content.trim());
    if (!target) return;
    setJustDone(null);
    await writeOne(target);
  };

  const goWeave = async () => {
    if (saving) return;
    const saved = await persist();
    if (saved) router.navigate({ pathname: '/book/[id]/cover', params: { id: bookId } });
  };

  const saveToc = () => persist().then((saved) => saved && setNotice('목차를 저장했어요.'));

  if (!book) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const busy = !!batch || !!writingKey;

  return (
    <Screen>
      <BookStepBar bookId={bookId} active="write" />

      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: rows.length ? space.xs : space.md }}>
        <Text style={type.title}>{rows.length ? `목차 ${rows.length}${unit}` : '목차 짜기'}</Text>
        <Text style={[type.small, { marginLeft: space.md }]}>
          {genreName(book.genre)} · {written}/{rows.length || 0}
          {unit}
        </Text>
      </View>
      {rows.length ? (
        <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.line, marginBottom: space.md, overflow: 'hidden' }}>
          <View style={{ width: `${Math.round((written / Math.max(1, rows.length)) * 100)}%`, height: 5, backgroundColor: colors.accent }} />
        </View>
      ) : null}

      <Card>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="책 제목"
          placeholderTextColor={colors.muted}
          maxLength={80}
          style={{ fontFamily: fonts.serif, fontSize: 19, lineHeight: 27, color: colors.ink, paddingVertical: 6 }}
        />
        <TextInput
          value={subtitle}
          onChangeText={setSubtitle}
          placeholder="부제 (없어도 됩니다)"
          placeholderTextColor={colors.muted}
          maxLength={120}
          style={{ fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.muted, paddingVertical: 4 }}
        />
      </Card>

      {!rows.length ? (
        <Card>
          <Text style={[type.small, { marginBottom: space.md }]}>목차가 없습니다. AI에게 맡기거나 직접 적어 보세요.</Text>
          <Button
            label={replanning ? '짜는 중…' : '🧭 AI에게 목차 맡기기'}
            onPress={replan}
            loading={replanning}
            disabled={saving}
          />
        </Card>
      ) : null}

      {rows.map((row, i) => {
        const writing = writingKey === row.key;
        const has = !!row.content.trim();
        return (
          <View
            key={row.key}
            style={{
              borderWidth: 1,
              borderColor: writing ? colors.accent : colors.line,
              borderRadius: radius.lg,
              backgroundColor: colors.white,
              paddingHorizontal: space.md,
              paddingTop: space.sm,
              paddingBottom: space.xs,
              marginBottom: space.sm,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[type.small, { width: 32, color: has ? colors.accent : colors.muted, fontFamily: fonts.sansBold }]}>
                {i + 1}
              </Text>
              <TextInput
                value={row.title}
                onChangeText={(v) => edit(row.key, { title: v })}
                placeholder={`${i + 1}${unit} 제목`}
                placeholderTextColor={colors.muted}
                maxLength={80}
                style={{ flex: 1, fontFamily: fonts.sansBold, fontSize: 15, color: colors.ink, paddingVertical: 8 }}
              />
            </View>
            <TextInput
              value={row.summary}
              onChangeText={(v) => edit(row.key, { summary: v })}
              placeholder="이 장에서 다룰 내용 한 줄"
              placeholderTextColor={colors.muted}
              maxLength={200}
              multiline
              style={{
                fontFamily: fonts.sans,
                fontSize: 13,
                lineHeight: 19,
                color: colors.muted,
                minHeight: 40,
                paddingVertical: 4,
                paddingLeft: 32,
              }}
            />

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', flex: 1, paddingLeft: 12 }}>
                <Pressable accessibilityRole="button" accessibilityLabel="위로" onPress={() => move(i, -1)} hitSlop={10} style={{ paddingHorizontal: 6, paddingVertical: 6 }}>
                  <Text style={{ fontFamily: fonts.sansBold, fontSize: 15, color: i === 0 ? colors.line : colors.muted }}>↑</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="아래로" onPress={() => move(i, 1)} hitSlop={10} style={{ paddingHorizontal: 6, paddingVertical: 6 }}>
                  <Text style={{ fontFamily: fonts.sansBold, fontSize: 15, color: i === rows.length - 1 ? colors.line : colors.muted }}>↓</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="장 지우기" onPress={() => remove(row.key)} hitSlop={10} style={{ paddingHorizontal: 6, paddingVertical: 6 }}>
                  <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12, color: colors.muted }}>지우기</Text>
                </Pressable>
                {has ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push({ pathname: '/read/[id]/[no]', params: { id: bookId, no: String(row.no) } })}
                    hitSlop={10}
                    style={{ paddingHorizontal: 6, paddingVertical: 6 }}
                  >
                    <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12, color: colors.accent }}>
                      {chars(row.content).toLocaleString()}자 · 읽기
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              {writing ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: space.sm }}>
                  <ActivityIndicator color={colors.accent} size="small" />
                  <Text style={[type.small, { marginLeft: space.xs }]}>쓰는 중…</Text>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={async () => {
                    if (saving || busy) return;
                    const saved = await persist();
                    if (!saved) return;
                    const target = saved.find((r) => r.key === row.key) ?? row;
                    await writeOne(target);
                  }}
                  hitSlop={8}
                  style={{ paddingLeft: space.sm, paddingRight: 4, paddingVertical: 6, flexShrink: 0 }}
                >
                  <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: has ? colors.muted : colors.accent }} numberOfLines={1}>
                    {has ? '다시 쓰기' : '✍️ 이 장 쓰기'}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        );
      })}

      <Pressable
        accessibilityRole="button"
        onPress={add}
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
        <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14, color: colors.muted }}>＋ 장 추가</Text>
      </Pressable>

      {justDone ? (
        <Card style={{ borderColor: colors.accent, backgroundColor: colors.tint }}>
          <Text style={[type.label, { fontFamily: fonts.sansBold }]}>
            {justDone.no}{unit} 완료!
          </Text>
          {justDone.nextNo ? (
            <Text style={[type.small, { marginTop: space.xs }]}>
              다음 {justDone.nextNo}{unit} 「{justDone.nextTitle || `${justDone.nextNo}${unit}`}」도 이어서 써 볼까요? 직전 장의 흐름과 아직 회수하지 못한 떡밥을 참고해서 씁니다.
            </Text>
          ) : (
            <Text style={[type.small, { marginTop: space.xs }]}>목차의 모든 장을 썼어요. 이제 표지와 완성으로 넘어갈 수 있어요.</Text>
          )}
          <Text style={[type.small, { marginTop: space.xs }]}>
            {justDone.written}/{justDone.total}{unit} 완료
          </Text>

          <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.md }]}>방금 쓴 부분, 어떻게 다듬을까요?</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: space.xs }}>
            {QUICK_REVISIONS.map((label) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                onPress={() => {
                  setRevisionSeed(label);
                  setRevisionOpen(true);
                }}
                style={{
                  paddingHorizontal: space.md,
                  paddingVertical: 6,
                  borderRadius: radius.pill,
                  borderWidth: 1,
                  borderColor: colors.line,
                  backgroundColor: colors.white,
                  marginRight: space.sm,
                  marginBottom: space.sm,
                }}
              >
                <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12, color: colors.ink }}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: colors.white,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: radius.md,
              paddingLeft: space.md,
              marginBottom: space.sm,
            }}
          >
            <TextInput
              value={revisionNote}
              onChangeText={setRevisionNote}
              placeholder="예: 둘째 문단 대화가 어색해 / 결말을 여운 남게"
              placeholderTextColor={colors.muted}
              maxLength={200}
              style={{ flex: 1, minHeight: 44, fontFamily: fonts.sans, fontSize: 13, color: colors.ink, paddingVertical: 8 }}
            />
            <Pressable
              accessibilityRole="button"
              disabled={!revisionNote.trim()}
              onPress={() => {
                setRevisionSeed(revisionNote.trim());
                setRevisionOpen(true);
              }}
              style={{ paddingHorizontal: space.md }}
            >
              <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: revisionNote.trim() ? colors.accent : colors.line }}>다듬기</Text>
            </Pressable>
          </View>

          {justDone.nextNo ? (
            <Button
              label={writingKey ? '쓰는 중…' : `바로 ${justDone.nextNo}${unit} 쓰기`}
              onPress={writeNextFromCard}
              loading={!!writingKey}
              disabled={saving}
              style={{ marginTop: space.md }}
            />
          ) : null}
          <Button
            variant="secondary"
            label="오늘 여기까지"
            onPress={finishForToday}
            disabled={saving || !!writingKey}
            style={{ marginTop: space.sm }}
          />
          <Text style={[type.small, { marginTop: space.sm, textAlign: 'center' }]}>
            오늘 여기까지를 누르면 {justDone.written}/{justDone.total}{unit} 진행률을 저장하고 서재로 가요.
          </Text>
        </Card>
      ) : null}

      {batch ? (
        <Card style={{ backgroundColor: colors.tint, borderColor: colors.tint }}>
          <Text style={[type.label, { fontFamily: fonts.sansBold }]}>
            {batch.done}/{batch.total}
            {unit} 썼어요
          </Text>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.white, marginTop: space.sm, overflow: 'hidden' }}>
            <View style={{ width: `${batch.total ? (batch.done / batch.total) * 100 : 0}%`, height: 6, backgroundColor: colors.accent }} />
          </View>
        </Card>
      ) : null}

      <ErrorText message={error} />
      {notice ? <Text style={[type.small, { marginBottom: space.md }]}>{notice}</Text> : null}

      {rows.length ? (
        <>
          <Button
            label={busy ? '쓰는 중…' : allWritten ? '② 엮기로 넘어가기' : `✍️ 다음 1${unit} 쓰기`}
            onPress={allWritten ? goWeave : writeNext}
            loading={!!writingKey}
            disabled={busy || saving}
            style={{ marginTop: space.xs }}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: space.md, paddingVertical: space.md }}>
            {!allWritten ? <LinkButton label="전체 이어 쓰기" onPress={writeAll} disabled={busy || saving} /> : null}
            <LinkButton label="목차 저장" onPress={saveToc} disabled={busy || saving} />
            <LinkButton label="다시 짜기" onPress={() => setAskReplan((v) => !v)} disabled={busy || saving} />
            <LinkButton
              label="책 홈"
              onPress={() => router.navigate({ pathname: '/book/[id]', params: { id: bookId } })}
            />
          </View>
        </>
      ) : null}

      {askReplan ? (
        <View style={{ marginTop: space.xs }}>
          <View
            style={{
              backgroundColor: colors.white,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: radius.md,
              paddingHorizontal: space.md,
              marginBottom: space.sm,
            }}
          >
            <TextInput
              value={feedback}
              onChangeText={setFeedback}
              placeholder="예) 3장을 더 구체적으로, 앞은 가볍게 뒤는 무겁게"
              placeholderTextColor={colors.muted}
              maxLength={200}
              multiline
              style={{
                minHeight: 56,
                paddingVertical: 12,
                fontFamily: fonts.sans,
                fontSize: 14,
                lineHeight: 20,
                color: colors.ink,
                textAlignVertical: 'center',
              }}
            />
          </View>
          <Button
            variant="secondary"
            label={replanning ? '다시 짜는 중…' : 'AI에게 목차 다시 짜기'}
            onPress={replan}
            loading={replanning}
            disabled={busy || saving}
          />
          <Text style={[type.small, { marginTop: space.xs, marginBottom: space.md }]}>
            쓴 장의 본문은 지우지 않고 제목·줄거리만 새로 잡습니다.
          </Text>
        </View>
      ) : null}
      {justDone ? (
        <RevisionSheet
          key={`rev-${justDone.no}-${revisionSeed ?? 'free'}`}
          visible={revisionOpen}
          bookId={book.id}
          chapterNo={justDone.no}
          initialInstruction={revisionSeed}
          onClose={() => {
            setRevisionOpen(false);
            setRevisionSeed(undefined);
            setRevisionNote('');
            load();
          }}
          onSaved={() => {
            setRevisionSeed(undefined);
            setRevisionNote('');
            load();
          }}
        />
      ) : null}
    </Screen>
  );
}
