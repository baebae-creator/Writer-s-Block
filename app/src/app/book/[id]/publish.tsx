import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { BookCover } from '../../../components/BookCover';
import { BookStepBar } from '../../../components/BookStepBar';
import { ExportPanel } from '../../../components/ExportPanel';
import { ExportPaywall } from '../../../components/ExportPaywall';
import { Button, Card, ErrorText, Loading, Screen } from '../../../components/ui';
import { BOOK_EXPORT_PRICE, useExportAccess } from '../../../lib/exportAccess';
import type { ExportResult } from '../../../lib/exportFiles';
import { EXPORT_TEST_BYPASS } from '../../../lib/purchases';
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
import { colors, fonts, space, type } from '../../../lib/theme';

type Book = {
  cover_url?: string | null;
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
  { key: 'public', name: '전체 공개' },
  { key: 'first_chapter', name: '1장 미리보기' },
  { key: 'private', name: '완성만 (비공개)' },
] as const;

const PAPER_URL = 'https://www.upaper.kr';

function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6}>
      <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.muted }}>{label}</Text>
    </Pressable>
  );
}

// 내보내기(③): 점검 → PDF·EPUB → (유페이퍼·출판사 투고) → 공개 범위.
// 표지·차례·판형 점검은 누구나 된다. 파일 만들기와 투고만 이 책 패키지(3,900원) 또는 글로 Pro가 필요하다.
// 투고는 앱이 대신 보내지 않는다. 메일 앱을 열어 주고, 주소·제목·본문은 앱이 채워 준다.
export default function Publish() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { access: exportAccess } = useExportAccess(id);
  const [paywall, setPaywall] = useState(false);
  // 개발·테스트용: 스토어 상품 등록 전에 결제 화면을 확인하고 끝까지 진행할 때만 쓴다(preview 빌드).
  const [testUnlocked, setTestUnlocked] = useState(false);
  const unlocked = !!exportAccess?.allowed || testUnlocked;
  const [book, setBook] = useState<Book | null>(null);
  const [chapters, setChapters] = useState<Ch[]>([]);
  const [visibility, setVisibility] = useState<'public' | 'first_chapter' | 'private'>('public');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exported, setExported] = useState<ExportResult | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [email, setEmail] = useState('');
  const [more, setMore] = useState(false);

  useEffect(() => {
    (async () => {
      const [{ data: b, error: e }, { data: c }, { data: auth }] = await Promise.all([
        supabase
          .from('books')
          .select('title,subtitle,logline,one_liner,genre,status,visibility,cover_style,cover_primary,cover_secondary,cover_url,profiles!books_author_id_fkey(nickname)')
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
      Alert.alert('메일 앱을 열지 못했어요', '투고 메일 내용을 복사해서 붙여 넣어 주세요.');
    }
  };

  if (!book) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const empty = chapters.filter((c) => !c.content.trim());
  const share = total ? written.reduce((n, c) => n + len(c.content) * Number(c.author_retention), 0) / total : 1;
  const checks = [
    { ok: written.length > 0, text: `쓴 장 ${written.length}/${chapters.length}` },
    { ok: empty.length === 0, text: empty.length ? `빈 장 ${empty.map((c) => c.no).join('·')}` : '빈 장 없음' },
    { ok: total >= 3000, text: `${total.toLocaleString()}자` },
    { ok: share >= 0.6, text: `저자 문장 ${Math.round(share * 100)}%` },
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
      <BookStepBar bookId={String(id)} active="export" />

      {/* 표지 한 장 + 점검 한 줄 */}
      <View style={{ flexDirection: 'row', marginBottom: space.lg }}>
        <BookCover
          title={book.title}
          subtitle={book.subtitle ?? undefined}
          author={book.profiles?.nickname}
          style={book.cover_style}
          photo={book.cover_url}
          primary={book.cover_primary}
          secondary={book.cover_secondary}
          width={96}
        />
        <View style={{ flex: 1, marginLeft: space.lg, justifyContent: 'center' }}>
          <Text style={[type.heading]} numberOfLines={2}>
            {book.title}
          </Text>
          <View style={{ marginTop: space.sm }}>
            {checks.map((c) => (
              <Text
                key={c.text}
                style={{ fontFamily: fonts.sans, fontSize: 12, lineHeight: 19, color: c.ok ? colors.muted : colors.danger }}
              >
                {c.ok ? '✓' : '!'} {c.text}
              </Text>
            ))}
          </View>
        </View>
      </View>

      {written.length && submission ? (
        <>
          <ExportPanel
            bookId={id}
            variant={exported ? 'secondary' : 'primary'}
            unlocked={unlocked}
            testMode={testUnlocked}
            onLocked={() => setPaywall(true)}
            onExported={setExported}
          />

          {/* 유페이퍼 · 출판사 투고 — 기본은 접어 두고 필요할 때만 펼친다 */}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: more }}
            onPress={() => {
              // 투고 도구도 패키지에 포함된다. 잠겨 있으면 펼치는 대신 결제 안내를 띄운다.
              if (!unlocked && !more) {
                setPaywall(true);
                return;
              }
              setMore((v) => !v);
            }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingVertical: space.md,
              borderTopWidth: 1,
              borderBottomWidth: more ? 0 : 1,
              borderColor: colors.line,
              marginTop: space.xs,
              marginBottom: more ? space.md : space.lg,
            }}
          >
            <Text style={type.label}>유페이퍼 · 출판사 투고</Text>
            <Text style={[type.small]}>{more ? '접기 ▴' : unlocked ? '펼치기 ▾' : `🔒 ${BOOK_EXPORT_PRICE} · Pro`}</Text>
          </Pressable>

          {more ? (
            <>
              {/* 유페이퍼 */}
              <Card>
                <Text style={type.label}>유페이퍼에 올리기</Text>
                <Text style={[type.small, { marginTop: space.xs, marginBottom: space.md }]}>
                  EPUB을 내려받아 올리고, 책 정보를 복사해 붙여 넣으면 됩니다.
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
                  <LinkButton label="책 정보 복사" onPress={() => copyText(paperMetadata(submission), '책 정보를 복사했어요')} />
                  <LinkButton label="유페이퍼 열기" onPress={() => WebBrowser.openBrowserAsync(PAPER_URL)} />
                  {exported?.files.epub ? (
                    <LinkButton label="EPUB 내려받기" onPress={() => WebBrowser.openBrowserAsync(exported.files.epub!.url)} />
                  ) : null}
                </View>
              </Card>

              {/* 출판사 투고 메일 */}
              <Card>
                <Text style={type.label}>출판사에 투고 메일</Text>
                <Text style={[type.small, { marginTop: space.xs, marginBottom: space.sm }]}>
                  고르면 메일 앱에 주소·제목·본문이 채워집니다. 원고 PDF는 직접 첨부해 주세요.
                </Text>

                {PUBLISHERS.filter((p) => p.email).map((p) => {
                  const on = picked.includes(p.name);
                  return (
                    <View key={p.name} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}>
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        onPress={() => setPicked((prev) => (on ? prev.filter((n) => n !== p.name) : [...prev, p.name]))}
                        hitSlop={6}
                        style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}
                      >
                        <View
                          style={{
                            width: 20,
                            height: 20,
                            borderRadius: 5,
                            borderWidth: 1,
                            borderColor: on ? colors.accent : colors.line,
                            backgroundColor: on ? colors.accent : colors.white,
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginRight: space.sm,
                          }}
                        >
                          <Text style={{ fontFamily: fonts.sansBold, fontSize: 11, color: colors.white }}>{on ? '✓' : ''}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[type.label, { fontFamily: fonts.sansBold }]} numberOfLines={1}>
                            {p.name}
                          </Text>
                          <Text style={[type.small, { fontSize: 12 }]} numberOfLines={1}>
                            {p.email}
                          </Text>
                        </View>
                      </Pressable>
                      <LinkButton
                        label="메일"
                        onPress={() => openMail(mailtoUrl(p.email!, submissionSubject(p, submission), submissionBody(submission)))}
                      />
                    </View>
                  );
                })}

                <Button
                  variant="secondary"
                  label={selectedEmails.length ? `선택한 ${selectedEmails.length}곳에 메일 쓰기` : '보낼 곳을 골라 주세요'}
                  onPress={() => {
                    if (!selectedEmails.length) return;
                    const first = PUBLISHERS.find((p) => p.email && picked.includes(p.name))!;
                    openMail(multiMailtoUrl(selectedEmails, submissionSubject(first, submission), submissionBody(submission)));
                  }}
                  disabled={!selectedEmails.length}
                  style={{ marginTop: space.md }}
                />
                <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: space.md }}>
                  <LinkButton
                    label="투고 메일 내용 복사"
                    onPress={() =>
                      copyText(
                        `제목: ${submissionSubject(PUBLISHERS[1], submission)}\n\n${submissionBody(submission)}`,
                        '투고 메일을 복사했어요',
                      )
                    }
                  />
                </View>
              </Card>

              {/* 홈페이지 폼 접수 */}
              <Card>
                <Text style={type.label}>홈페이지 폼으로만 받는 곳</Text>
                {PUBLISHERS.filter((p) => p.form).map((p) => (
                  <Pressable
                    key={p.name}
                    accessibilityRole="button"
                    onPress={() => WebBrowser.openBrowserAsync(p.form!)}
                    style={{ paddingVertical: space.sm }}
                  >
                    <Text style={[type.label, { fontFamily: fonts.sansBold }]}>{p.name} ›</Text>
                  </Pressable>
                ))}
              </Card>
            </>
          ) : null}
        </>
      ) : null}

      {published ? (
        <>
          <Text style={[type.body, { marginBottom: space.md }]}>서재에 공개된 책입니다.</Text>
          <Button variant="secondary" label="서재에서 내리기" onPress={unpublish} loading={busy} />
        </>
      ) : (
        <>
          <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.md, marginBottom: space.xs }]}>공개 범위</Text>
          {VISIBILITY.map((v) => {
            const on = visibility === v.key;
            return (
              <Pressable
                key={v.key}
                onPress={() => setVisibility(v.key)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 9 }}
              >
                <View
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 9,
                    borderWidth: on ? 5 : 1,
                    borderColor: on ? colors.accent : colors.line,
                    marginRight: space.md,
                  }}
                />
                <Text style={[type.label, { color: on ? colors.ink : colors.muted }]}>{v.name}</Text>
              </Pressable>
            );
          })}
          <ErrorText message={error} />
          <Button
            variant={exported ? 'primary' : 'secondary'}
            label={visibility === 'private' ? '완성으로 표시' : '서재에 공개하기'}
            onPress={publish}
            loading={busy}
            disabled={!written.length}
            style={{ marginTop: space.sm }}
          />
        </>
      )}

      <ExportPaywall
        visible={paywall}
        bookTitle={book.title}
        onClose={() => setPaywall(false)}
        onSingle={() => {
          setPaywall(false);
          router.push({ pathname: '/subscribe', params: { reason: 'export', bookId: String(id), pick: 'single' } });
        }}
        onPro={() => {
          setPaywall(false);
          router.push({ pathname: '/subscribe', params: { reason: 'export', bookId: String(id), pick: 'pro' } });
        }}
        testAvailable={EXPORT_TEST_BYPASS && !unlocked}
        onTest={() => {
          setPaywall(false);
          setTestUnlocked(true);
        }}
      />
    </Screen>
  );
}
