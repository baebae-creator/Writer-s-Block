import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, Chip, ErrorText, Loading, Screen, Title } from '../components/ui';
import { supabase } from '../lib/supabase';
import { colors, space, type } from '../lib/theme';

type Stats = Record<string, number | null>;
type Report = {
  id: string; reason: string; detail: string; status: string; created_at: string;
  book_id: string | null; review_id: string | null;
  books: { title: string; status: string } | null;
  reviews: { comment: string; rating: number } | null;
};
type Fb = { id: string; kind: string; message: string; app_version: string; device: string; status: string; created_at: string };

const STAT_NAME: Record<string, string> = {
  users: '회원', users_7d: '최근 7일 가입', books: '만든 책', published: '공개된 책', chapters_written: '쓴 장',
  subscribers: '구독자', free_passes_30d: '무료 체험(30일)', ai_calls_24h: 'AI 호출(24시간)', ai_adopt_rate: 'AI 채택률',
  open_reports: '미처리 신고', new_feedback: '새 의견',
};
const REASON: Record<string, string> = {
  spam: '스팸', hate: '혐오', sexual: '선정', violence: '폭력', copyright: '저작권', privacy: '개인정보', other: '기타',
};

// 운영자 화면: 관리자 계정에만 보인다(권한은 DB가 판단). 신고 처리, 의견 확인, 전체 통계.
export default function Admin() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [tab, setTab] = useState<'reports' | 'feedback'>('reports');
  const [reports, setReports] = useState<Report[]>([]);
  const [feedback, setFeedback] = useState<Fb[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, r, f] = await Promise.all([
      supabase.rpc('admin_stats'),
      supabase
        .from('reports')
        .select('id,reason,detail,status,created_at,book_id,review_id,books(title,status),reviews(comment,rating)')
        .eq('status', 'open')
        .order('created_at', { ascending: false })
        .limit(50),
      supabase.from('feedback').select('*').neq('status', 'done').order('created_at', { ascending: false }).limit(50),
    ]);
    if (s.error) return setError('관리자만 볼 수 있습니다.');
    setStats(s.data as Stats);
    setReports((r.data ?? []) as unknown as Report[]);
    setFeedback((f.data ?? []) as Fb[]);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const setReport = async (id: string, status: 'actioned' | 'dismissed') => {
    await supabase.from('reports').update({ status }).eq('id', id);
    load();
  };
  const unpublish = async (r: Report) => {
    if (r.book_id) await supabase.from('books').update({ status: 'done', visibility: 'private' }).eq('id', r.book_id);
    await setReport(r.id, 'actioned');
  };
  const deleteReview = async (r: Report) => {
    if (r.review_id) await supabase.from('reviews').delete().eq('id', r.review_id);
    await setReport(r.id, 'actioned');
  };
  const setFb = async (id: string, status: 'seen' | 'done') => {
    await supabase.from('feedback').update({ status }).eq('id', id);
    load();
  };

  if (error) return <Screen><ErrorText message={error} /></Screen>;
  if (!stats) return <Screen><Loading /></Screen>;

  return (
    <Screen>
      <Title sub="권한은 DB가 확인합니다">운영</Title>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.md }}>
        {Object.keys(STAT_NAME).map((k) => (
          <Card key={k} style={{ width: '48%', marginRight: '2%' }}>
            <Text style={type.small}>{STAT_NAME[k]}</Text>
            <Text style={type.heading}>
              {k === 'ai_adopt_rate' ? (stats[k] == null ? '-' : `${Math.round(Number(stats[k]) * 100)}%`) : (stats[k] ?? 0).toLocaleString()}
            </Text>
          </Card>
        ))}
      </View>

      <View style={{ flexDirection: 'row', marginBottom: space.sm }}>
        <Chip label={`신고 ${reports.length}`} selected={tab === 'reports'} onPress={() => setTab('reports')} />
        <Chip label={`의견 ${feedback.length}`} selected={tab === 'feedback'} onPress={() => setTab('feedback')} />
      </View>

      {tab === 'reports'
        ? reports.map((r) => (
            <Card key={r.id}>
              <Text style={[type.small, { color: colors.accent }]}>
                {REASON[r.reason] ?? r.reason} · {new Date(r.created_at).toLocaleString('ko-KR')}
              </Text>
              <Text style={[type.label, { marginTop: space.xs }]}>
                {r.books ? `책: ${r.books.title}` : r.reviews ? `리뷰(★${r.reviews.rating}): ${r.reviews.comment || '(내용 없음)'}` : '(삭제된 대상)'}
              </Text>
              {r.detail ? <Text style={[type.small, { marginTop: space.xs }]}>{r.detail}</Text> : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: space.sm }}>
                {r.book_id ? <Chip label="책 공개 중단" onPress={() => unpublish(r)} /> : null}
                {r.review_id ? <Chip label="리뷰 삭제" onPress={() => deleteReview(r)} /> : null}
                <Chip label="문제없음" onPress={() => setReport(r.id, 'dismissed')} />
              </View>
            </Card>
          ))
        : feedback.map((f) => (
            <Card key={f.id}>
              <Text style={[type.small, { color: colors.accent }]}>
                {f.kind} · {f.app_version} · {f.device} · {new Date(f.created_at).toLocaleString('ko-KR')}
              </Text>
              <Text style={[type.body, { marginTop: space.xs }]}>{f.message}</Text>
              <View style={{ flexDirection: 'row', marginTop: space.sm }}>
                {f.status === 'new' ? <Chip label="읽음" onPress={() => setFb(f.id, 'seen')} /> : null}
                <Chip label="처리 완료" onPress={() => setFb(f.id, 'done')} />
              </View>
            </Card>
          ))}
      {(tab === 'reports' ? reports : feedback).length === 0 ? <Text style={type.small}>처리할 항목이 없습니다.</Text> : null}
      <Button variant="secondary" label="새로고침" onPress={load} style={{ marginTop: space.md }} />
    </Screen>
  );
}
