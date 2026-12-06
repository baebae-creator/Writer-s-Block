import { Modal, Pressable, Text, View } from 'react-native';
import { BOOK_EXPORT_PRICE, PRO_MONTHLY_PRICE } from '../lib/exportAccess';
import { colors, fonts, radius, space, type } from '../lib/theme';
import { Button } from './ui';

// 내보내기 잠금 안내 시트.
// 글은 무료로 쓰게 두고, 내보낼 때만 두 가지 중 하나를 고르게 한다.
//   ① 이 책만 정식 패키지 4,900원   ② 글로 Pro 월 3,000원(모든 책)
export function ExportPaywall({
  visible,
  bookTitle,
  onClose,
  onSingle,
  onPro,
  onTest,
  testAvailable = false,
}: {
  visible: boolean;
  bookTitle?: string;
  onClose: () => void;
  onSingle: () => void;
  onPro: () => void;
  onTest?: () => void;
  testAvailable?: boolean;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        onPress={onClose}
        style={{ flex: 1, backgroundColor: 'rgba(26,24,22,0.45)', justifyContent: 'center', padding: space.lg }}
      >
        <Pressable
          onPress={() => {}}
          style={{ backgroundColor: colors.paper, borderRadius: radius.lg, padding: space.xl }}
        >
          <Text style={type.brand}>GLOW · 글로</Text>
          <Text style={[type.title, { marginTop: space.sm }]}>정식 출판 패키지</Text>
          <Text style={[type.body, { marginTop: space.sm }]}>
            글 쓰기와 읽기는 무료예요. 표지·차례·판형도 그대로 미리 볼 수 있어요.
            {'\n'}
            {bookTitle ? `『${bookTitle}』을 ` : ''}내보낼 때만 결제합니다.
          </Text>

          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.lg }}>
            <OptionCard
              label="이 책만"
              price={BOOK_EXPORT_PRICE}
              note="1권 · PDF·EPUB·표지"
              onPress={onSingle}
            />
            <OptionCard label="글로 Pro" price={`월 ${PRO_MONTHLY_PRICE}`} note="모든 책 무제한" onPress={onPro} highlight />
          </View>

          <View style={{ marginTop: space.md }}>
            <Text style={[type.small]}>
              · 이 책만: 이 책 1권의 정식 PDF·EPUB·표지 파일 + 유페이퍼·출판사 투고
            </Text>
            <Text style={[type.small, { marginTop: space.xs }]}>
              · 글로 Pro: 모든 책 무제한 내보내기·투고 + 서재의 모든 책 끝까지 읽기
            </Text>
          </View>

          <View style={{ marginTop: space.lg }}>
            <Button label="나중에" variant="secondary" onPress={onClose} />
          </View>

          {testAvailable && onTest ? (
            <Pressable accessibilityRole="button" onPress={onTest} style={{ paddingVertical: space.md }}>
              <Text style={[type.small, { textAlign: 'center', textDecorationLine: 'underline' }]}>
                테스트로 열기 (결제 없이 확인)
              </Text>
            </Pressable>
          ) : null}

          <Text style={[type.small, { marginTop: space.sm, textAlign: 'center' }]}>
            결제는 구글플레이·앱스토어 계정으로 청구됩니다.
          </Text>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function OptionCard({
  label,
  price,
  note,
  onPress,
  highlight,
}: {
  label: string;
  price: string;
  note: string;
  onPress: () => void;
  highlight?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        borderWidth: highlight ? 2 : 1,
        borderColor: highlight ? colors.accent : colors.line,
        backgroundColor: highlight ? colors.tint : colors.white,
        borderRadius: radius.md,
        paddingVertical: space.md,
        paddingHorizontal: space.sm,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: colors.ink }} numberOfLines={1}>
        {label}
      </Text>
      <Text style={{ fontFamily: fonts.serif, fontSize: 17, color: highlight ? colors.accent : colors.ink, marginTop: 2 }}>
        {price}
      </Text>
      <Text style={{ fontFamily: fonts.sans, fontSize: 11, color: colors.muted, marginTop: 2 }} numberOfLines={1}>
        {note}
      </Text>
    </Pressable>
  );
}
