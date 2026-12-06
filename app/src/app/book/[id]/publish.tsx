import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { BookCover } from '../../../components/BookCover';
import { ExportPanel } from '../../../components/ExportPanel';
import { Button, Card, ErrorText, Loading, Screen, Title } from '../../../components/ui';
import type { ExportResult } from '../../../lib/exportFiles';
import type { CoverStyle } from '../../../lib/genreData';
import { genreName } from '../../../lib/genres';
import { supabase } from '../../../lib/supabase';
import {
  PUBLISHERS,
  mailtoUrl,
  multiMailtoUrl,
  paperMetadata,
  submissionBody,
  submissionSubject,
  type SubmissionInput,
} from '../../../lib/submissions';
import { colors, fonts, radius, space, type } from '../../../lib/theme';

type Book = {
  title: string;
  subtitle: string | null;
  logline: string | null;
  one_liner: string;
  genre: string;
  status: string;
  visibility: string;
  cover_style: CoverStyle;
  cover_primary: string;
  cover_secondary: string;
  profiles: { nickname: string } | null;
};
type Ch = { no: number; title: string; content: string; author_retention: number };

const VISIBILITY = [
  { key: 'public', name: '전체 공개', hint: '구독자가 모든 장을 읽을 수 있습니다.' },
  { key: 'first_chapter', name: '1장 미리보기', hint: '1장만 공개하고 나머지는 나만 봅니다.' },
  { key: 'private', name: '완성만 (비공개)', hint: '서재에 올리지 않고 내 책장에만 둡니다.' },
] as const;

const PAPER_URL = 'https://www.upaper.kr';

// 완성·공개: 점검표 → 파일(PDF·EPUB) → 유페이퍼 → 출판사 투고 → 공개 범위.
// 투고는 앱이 대신 보내지 않는다. 메일 앱을 열어 주고, 주소·제목·본문은 앱이 채워 준다.
export default function Publish() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [book, setBook] = useState<Book | null>(null);
  const [chapters, setChapters] = useState<Ch[]>([]);
  const [visibility, setVisibility] = useState<'public' | 'first_chapter' | 'private'>('public');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exported, setExported] = useState<ExportResult | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [email, setEmail] = useState('');

  useEffect(() => {
    (async () => {
      const [{ data: b, error: e }, { data: c }, { data: auth }] = await Promise.all([
        supabase
          .from('books')
          .select('title,subtitle,logline,one_liner,genre,status,visibility,cover_style,cover_primary,cover_secondary,profiles!books_author_id_fkey(nickname)')
          .eq('id', id)
          .single(),
        supabase.from('chapters').select('no,title,content,author_retention').eq('book_id', id).order('no'),
        supabase.auth.getUser(),
      ]);
      if (e || !b) return setError(e?.message ?? '책을 찾을 수 없습니다.');
      setBook(b as unknown as Book);
      if (b.visibility !== 'private') setVisibility(b.visibility as 'public' | 'first_chapter');
      setChapters((c ?? []) as Ch[]);
      const mail = auth?.user?.email;
      if (mail) setEmail(mail);
    })();
  }, [id]);

  const len = (t: string) => t.replace(/\s/g, '').length;
  const written = useMemo(() => chapters.filter((c) => c.content.trim()), [chapters]);
  const total = useMemo(() => written.reduce((n, c) => n + len(c.content), 0), [written]);
  const submission: SubmissionInput | null = useMemo(() => {
    if (!book) return null;
    return {
      title: book.title,
      subtitle: book.subtitle,
      author: book.profiles?.nickname ?? '저자',
      genreName: genreName(book.genre),
      intro: book.logline || book.one_liner,
      chapterTitles: written.map((c) => c.title),
      chapterCount: written.length,
      charCount: total,
      pdfUrl: exported?.files.pdf?.url ?? null,
      contact: email,
    };
  }, [book, written, total, exported, email]);

  const copyText = async (text: string, done: string) => {
    await Clipboard.setStringAsync(text);
    Alert.alert(done, '복사했어요. 메일·유페이퍼에 붙여 넣으면 됩니다.');
  };

  const openMail = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('메일 앱을 열지 못했어요', '아래 본문을 복사해서 메일 앱에 붙여 넣어 주세요.');
    }
  };

  if (!book) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const empty = chapters.filter((c) => !c.content.trim());
  const share = total ? written.reduce((n, c) => n + len(c.content) * Number(c.author_retention), 0) / total : 1;
  const checks = [
    { ok: written.length > 0, text: `쓴 장 ${written.length}/${chapters.length}` },
    { ok: empty.length === 0, text: empty.length ? `비어 있는 장: ${empty.map((c) => c.no).join(', ')}장` : '빈 장 없음' },
    { ok: total >= 3000, text: `분량 ${total.toLocaleString()}자 (짧은 책 권장 3,000자 이상)` },
    { ok: share >= 0.6, text: `저자가 쓴 문장 ${Math.round(share * 100)}% (서재에 표시됩니다)` },
  ];
  const published = book.status === 'published';

  const publish = async () => {
    setBusy(true);
    setError(null);
    const status = visibility === 'private' ? 'done' : 'published';
    const { error: e } = await supabase.from('books').update({ status, visibility }).eq('id', id);
    setBusy(false);
    if (e) return setError(e.message);
    router.replace({ pathname: '/book/[id]', params: { id } });
  };

  const unpublish = async () => {
    setBusy(true);
    const { error: e } = await supabase.from('books').update({ status: 'done', visibility: 'private' }).eq('id', id);
    setBusy(false);
    if (e) return setError(e.message);
    router.replace({ pathname: '/book/[id]', params: { id } });
  };

  const selectedEmails = PUBLISHERS.filter((p) => p.email && picked.includes(p.name)).map((p) => p.email!) as string[];

  return (
    <Screen>
      <Title sub={published ? '서재에 공개된 책입니다' : '마지막 점검'}>완성 · 공개</Title>
      <View style={{ alignItems: 'center', marginBottom: space.lg }}>
        <BookCover
          title={book.title}
          subtitle={book.subtitle ?? undefined}
          author={book.profiles?.nickname}
          style={book.cover_style}
          primary={book.cover_primary}
          secondary={book.cover_secondary}
          width={160}
        />
      </View>

      <Card>
        {checks.map((c) => (
          <Text key={c.text} style={[type.body, { color: c.ok ? colors.ink : colors.danger, marginBottom: space.xs }]}>
            {c.ok ? '✓' : '!'} {c.text}
          </Text>
        ))}
        {empty.length ? (
          <Text style={[type.small, { marginTop: space.xs }]}>비어 있는 장은 파일·합본에서 빠집니다(번호는 1부터 다시 매깁니다).</Text>
        ) : null}
      </Card>

      {written.length && submission ? (
        <>
          <ExportPanel bookId={id} onExported={setExported} />

          {/* 유페이퍼 바로 올리기 */}
          <Card>
            <Text style={type.label}>유페이퍼에 올리기</Text>
            <Text style={[type.small, { marginTop: space.xs, marginBottom: space.md }]}>
              전자책은 앱이 대신 등록하지 않습니다. 파일과 책 정보를 준비해 두고, 유페이퍼에서 올리면 됩니다.
            </Text>
            {[
              '1. 위에서 EPUB·표지를 내려받아요',
              '2. 아래에서 책 정보를 복사해요',
              '3. 유페이퍼를 열어 올려요',
            ].map((line) => (
              <Text key={line} style={[type.small, { marginBottom: 2 }]}>{line}</Text>
            ))}
            <Button
              variant="secondary"
              label="책 정보 복사 (제목·소개·분량)"
              onPress={() => copyText(paperMetadata(submission), '책 정보를 복사했어요')}
              style={{ marginTop: space.md }}
            />
            <Button
              variant="secondary"
              label="유페이퍼 열기 (upaper.kr)"
              onPress={() => WebBrowser.openBrowserAsync(PAPER_URL)}
              style={{ marginTop: space.sm }}
            />
            {exported?.files.epub ? (
              <Button
                variant="secondary"
                label="EPUB 내려받기"
                onPress={() => WebBrowser.openBrowserAsync(exported.files.epub!.url)}
                style={{ marginTop: space.sm }}
              />
            ) : (
              <Text style={[type.small, { marginTop: space.sm }]}>EPUB을 먼저 만들어야 올릴 수 있어요.</Text>
            )}
          </Card>

          {/* 출판사 투고 메일 */}
          <Card>
            <Text style={type.label}>출판사에 투고 메일 보내기</Text>
            <Text style={[type.small, { marginTop: space.xs }]}>
              보낼 곳을 고르면 메일 앱에 주소·제목·본문이 채워집니다. 원고 PDF는 메일에 직접 첨부해 주세요.
            </Text>
            <Text style={[type.small, { marginTop: space.xs, marginBottom: space.md }]}>
              주소는 2026-12-03 각사 공식 페이지에서 확인한 값입니다.
            </Text>

            {PUBLISHERS.filter((p) => p.email).map((p) => {
              const on = picked.includes(p.name);
              return (
                <Pressable
                  key={p.name}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  onPress={() => setPicked((prev) => (on ? prev.filter((n) => n !== p.name) : [...prev, p.name]))}
                  style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm }}
                >
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: on ? colors.accent : colors.line,
                      backgroundColor: on ? colors.accent : colors.white,
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: space.md,
                    }}
                  >
                    <Text style={{ fontFamily: fonts.sansBold, fontSize: 12, color: colors.white }}>{on ? '✓' : ''}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[type.label, { fontFamily: fonts.sansBold }]}>{p.name}</Text>
                    <Text style={[type.small, { marginTop: 1 }]} numberOfLines={1}>
                      {p.email}
                      {p.note ? ` · ${p.note}` : ''}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openMail(mailtoUrl(p.email!, submissionSubject(p, submission), submissionBody(submission)))}
                    hitSlop={8}
                    style={{
                      paddingHorizontal: space.md,
                      paddingVertical: 6,
                      borderRadius: radius.pill,
                      borderWidth: 1,
                      borderColor: colors.line,
                      backgroundColor: colors.paper,
                    }}
                  >
                    <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12, color: colors.ink }}>메일</Text>
                  </Pressable>
                </Pressable>
              );
            })}

            <Button
              label={selectedEmails.length ? `선택한 ${selectedEmails.length}곳에 메일 쓰기` : '보낼 출판사를 골라 주세요'}
              onPress={() => {
                if (!selectedEmails.length) return;
                const first = PUBLISHERS.find((p) => p.email && picked.includes(p.name))!;
                openMail(multiMailtoUrl(selectedEmails, submissionSubject(first, submission), submissionBody(submission)));
              }}
              disabled={!selectedEmails.length}
              style={{ marginTop: space.md }}
            />
            <Button
              variant="secondary"
              label="투고 메일 내용 복사"
              onPress={() =>
                copyText(
                  `제목: ${submissionSubject(PUBLISHERS[1], submission)}\n\n${submissionBody(submission)}`,
                  '투고 메일을 복사했어요',
                )
              }
              style={{ marginTop: space.sm }}
            />
            <Text style={[type.small, { marginTop: space.sm }]}>
              메일 앱이 길면 본문이 잘릴 수 있어요. 그때는 ‘투고 메일 내용 복사’로 붙여 넣으세요.
              {exported?.files.pdf ? ' 본문에 들어간 PDF 링크는 1시간 동안 열립니다.' : ''}
            </Text>
          </Card>

          {/* 홈페이지 폼 접수 */}
          <Card>
            <Text style={type.label}>홈페이지에서만 받는 곳</Text>
            <Text style={[type.small, { marginTop: space.xs, marginBottom: space.sm }]}>
              아래 네 곳은 메일 대신 홈페이지 폼으로 접수합니다(보안문자가 나올 수 있어요).
            </Text>
            {PUBLISHERS.filter((p) => p.form).map((p) => (
              <Pressable
                key={p.name}
                accessibilityRole="button"
                onPress={() => WebBrowser.openBrowserAsync(p.form!)}
                style={{ paddingVertical: space.sm }}
              >
                <Text style={[type.label, { fontFamily: fonts.sansBold }]}>{p.name} ›</Text>
                <Text style={[type.small, { marginTop: 1 }]}>{p.note}</Text>
              </Pressable>
            ))}
          </Card>
        </>
      ) : null}

      {published ? (
        <Button variant="secondary" label="서재에서 내리기" onPress={unpublish} loading={busy} />
      ) : (
        <>
          <Text style={[type.label, { marginBottom: space.sm }]}>공개 범위</Text>
          {VISIBILITY.map((v) => (
            <Pressable key={v.key} onPress={() => setVisibility(v.key)} accessibilityRole="radio"
              accessibilityState={{ checked: visibility === v.key }}>
              <Card style={visibility === v.key ? { borderColor: colors.accent, borderWidth: 2 } : undefined}>
                <Text style={type.label}>{v.name}</Text>
                <Text style={type.small}>{v.hint}</Text>
              </Card>
            </Pressable>
          ))}
          <ErrorText message={error} />
          <Button
            label={visibility === 'private' ? '완성으로 표시' : '서재에 공개하기'}
            onPress={publish}
            loading={busy}
            disabled={!written.length}
          />
          <Text style={[type.small, { marginTop: space.md }]}>
            공개 후에도 내용을 고칠 수 있고, 언제든 서재에서 내릴 수 있습니다.
          </Text>
        </>
      )}
    </Screen>
  );
}
