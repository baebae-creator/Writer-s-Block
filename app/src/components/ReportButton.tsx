import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { space, type } from '../lib/theme';
import { Button, Card, Chip, Field } from './ui';

const REASONS = [
  ['spam', '스팸·광고'],
  ['hate', '혐오·차별'],
  ['sexual', '선정적 내용'],
  ['violence', '폭력·위협'],
  ['copyright', '저작권 침해'],
  ['privacy', '개인정보 노출'],
  ['other', '기타'],
] as const;

// 신고: 공개된 책이나 리뷰에서 문제를 알린다(운영자가 확인 후 조치).
export function ReportButton({ bookId, reviewId, label = '신고' }: { bookId?: string; reviewId?: string; label?: string }) {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<(typeof REASONS)[number][0]>('spam');
  const [detail, setDetail] = useState('');
  const [done, setDone] = useState(false);

  const send = async () => {
    if (!session) return;
    const { error } = await supabase.from('reports').insert({
      reporter_id: session.user.id,
      book_id: bookId ?? null,
      review_id: reviewId ?? null,
      reason,
      detail: detail.trim().slice(0, 500),
    });
    if (!error) setDone(true);
  };

  if (done) return <Text style={type.small}>신고를 받았습니다. 확인 후 조치하겠습니다.</Text>;
  if (!open)
    return (
      <Text onPress={() => setOpen(true)} style={[type.small, { textDecorationLine: 'underline' }]}>
        {label}
      </Text>
    );
  return (
    <Card style={{ marginTop: space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {REASONS.map(([k, name]) => (
          <Chip key={k} label={name} selected={reason === k} onPress={() => setReason(k)} />
        ))}
      </View>
      <Field value={detail} onChangeText={setDetail} placeholder="자세한 내용 (선택)" multiline maxLength={500} />
      <Button variant="secondary" label="신고 보내기" onPress={send} />
    </Card>
  );
}
