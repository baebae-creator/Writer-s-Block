import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, ErrorText, Field, Loading, Screen, Title } from '../../../components/ui';
import { nextInterviewStep, type InterviewStep } from '../../../lib/ai';
import { updateOutcome } from '../../../lib/style';
import { supabase } from '../../../lib/supabase';
import { colors, radius, space, type } from '../../../lib/theme';

const STAGE_NAME: Record<string, string> = {
  '1_원점': '원점 · 책의 씨앗',
  '2_장면': '장면 · 그날로 돌아가기',
  '3_감정': '감정 · 그때와 지금',
  '4_의미': '의미 · 남은 것',
  '5_보편화': '독자 · 누구에게 건넬까',
  '6_장르': '장르 · 재료 다듬기',
};

// 인터뷰: 질문은 한 번에 2~3개. 답이 길면 AI가 꼬리 질문 1개를 붙인다(답은 저자의 말 그대로 저장).
export default function Interview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [step, setStep] = useState<InterviewStep | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      nextInterviewStep(id).then(
        (next) => {
          setStep(next);
          setAnswers({});
          setError(null);
        },
        (e) => setError(e instanceof Error ? e.message : String(e)),
      ),
    [id],
  );

  useEffect(() => {
    let alive = true;
    nextInterviewStep(id).then(
      (next) => alive && setStep(next),
      (e) => alive && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  const save = async () => {
    if (!step) return;
    const asked = [...(step.follow_up ? [step.follow_up] : []), ...step.questions];
    const rows = asked
      .filter((q) => (answers[q.id] ?? '').trim().length > 0)
      .map((q) => ({ book_id: id, question_id: q.id, question: q.text, answer: answers[q.id].trim() }));
    if (!rows.length) {
      setError('하나 이상 답해 주세요. 짧아도 괜찮습니다.');
      return;
    }
    setBusy(true);
    try {
      const { error: e } = await supabase.from('interview_answers').upsert(rows, { onConflict: 'book_id,question_id' });
      if (e) throw e;
      // AI 꼬리 질문에 대한 저자 반응 기록: 답했으면 채택, 비웠으면 거절
      const f = step.follow_up;
      if (f?.generation_id) {
        const answered = (answers[f.id] ?? '').trim().length > 0;
        await updateOutcome({ generationId: f.generation_id, outcome: answered ? 'accepted' : 'rejected', aiText: f.text });
      }
      setStep(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // 답하기 어려운 질문은 건너뛴다(빈 답으로 저장해 다시 묻지 않음)
  const skip = async (qid: string, text: string) => {
    await supabase.from('interview_answers').upsert(
      { book_id: id, question_id: qid, question: text, answer: '' },
      { onConflict: 'book_id,question_id' },
    );
    setStep((s) => (s ? { ...s, questions: s.questions.filter((q) => q.id !== qid) } : s));
  };

  if (!step) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const pct = step.progress.total ? step.progress.answered / step.progress.total : 0;

  if (step.done) {
    return (
      <Screen>
        <Title sub={`${step.progress.total}개 질문 완료`}>인터뷰를 마쳤습니다</Title>
        <Card>
          <Text style={type.body}>
            당신이 한 말들이 책의 재료가 됩니다. 다음 단계에서 이 답들을 장면·인물·대사 같은 소재 카드로 나눕니다.
          </Text>
        </Card>
        <Button
          label="소재 카드 만들기"
          onPress={() => router.replace({ pathname: '/book/[id]/materials', params: { id } })}
        />
        <Button variant="secondary" label="책으로 돌아가기" onPress={() => router.back()} style={{ marginTop: space.md }} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title sub={step.stage?.purpose}>{STAGE_NAME[step.stage?.name ?? ''] ?? '인터뷰'}</Title>

      <View style={{ height: 6, backgroundColor: colors.line, borderRadius: radius.pill, marginBottom: space.xs }}>
        <View style={{ height: 6, width: `${Math.round(pct * 100)}%`, backgroundColor: colors.accent, borderRadius: radius.pill }} />
      </View>
      <Text style={[type.small, { marginBottom: space.lg }]}>
        {step.progress.answered} / {step.progress.total} · 생각나는 대로, 말하듯이 적어도 됩니다
      </Text>

      {step.follow_up ? (
        <Card style={{ backgroundColor: colors.tint, borderColor: colors.tint }}>
          <Text style={[type.small, { color: colors.accent }]}>방금 답에서 이어지는 질문</Text>
          <Text style={[type.label, { marginVertical: space.sm }]}>{step.follow_up.text}</Text>
          <Field
            value={answers[step.follow_up.id] ?? ''}
            onChangeText={(t) => setAnswers({ ...answers, [step.follow_up!.id]: t })}
            multiline
            placeholder="답하지 않아도 됩니다"
          />
        </Card>
      ) : null}

      {step.questions.map((q) => (
        <Card key={q.id}>
          <Text style={[type.label, { marginBottom: space.sm }]}>{q.text}</Text>
          <Field value={answers[q.id] ?? ''} onChangeText={(t) => setAnswers({ ...answers, [q.id]: t })} multiline />
          <Text onPress={() => skip(q.id, q.text)} style={[type.small, { textDecorationLine: 'underline' }]}>
            이 질문은 건너뛸게요
          </Text>
        </Card>
      ))}

      <ErrorText message={error} />
      <Button label="저장하고 다음 질문" onPress={save} loading={busy} />
      {/* 질문을 건너뛰다 막혀도 화면에 갇히지 않게: 언제나 나갈 수 있는 길을 둔다. */}
      <Button
        variant="secondary"
        label="나가기 · 책으로 돌아가기"
        style={{ marginTop: space.md }}
        onPress={() => (router.canGoBack() ? router.back() : router.replace({ pathname: '/book/[id]', params: { id } }))}
      />
      {step.ai === 'off' ? (
        <Text style={[type.small, { marginTop: space.md }]}>지금은 기본 질문만 나옵니다. (AI 꼬리 질문 꺼짐)</Text>
      ) : null}
    </Screen>
  );
}
