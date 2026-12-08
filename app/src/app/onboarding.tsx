import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { markOnboardingSeen } from '../lib/onboarding';
import { colors, fonts, radius, space, type } from '../lib/theme';

const PAGES = [
  {
    kicker: 'GLOW · 글로',
    title: '톡 하듯 답하면\n한 권이 됩니다',
    body: '빈 칸을 채우지 않아도 돼요. “그때 표정은 어땠어요?” 같은 질문에 한두 문장씩 답장하듯 답하면, 그 말이 장면이 되고 원고가 됩니다.',
    kind: 'talk' as const,
  },
  {
    kicker: '두 갈래',
    title: '소설은 설정 시트,\n편지는 실제 기억',
    body: '소설은 세계관·인물·떡밥을 시트에 붙여 두고 20장이 지나도 흐름을 지켜요. 편지는 연인·부모님과의 실제 기억과 말투만으로, 상투적인 말 없이 씁니다.',
    kind: 'genre' as const,
  },
  {
    kicker: '마무리',
    title: '표지 42종,\n완성하면 알림',
    body: '사진·타이포·미니멀까지 42가지 표지에서 고르고, 이어 쓸 타이밍에는 글로가 한 줄만 알려 드려요.',
    kind: 'cover' as const,
  },
];

// 첫 실행에 한 번 보여 주는 3장 튜토리얼. 서재 > 튜토리얼 다시 보기로 언제든 볼 수 있다.
export default function Onboarding() {
  const { replay } = useLocalSearchParams<{ replay?: string }>();
  const { width } = useWindowDimensions();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [page, setPage] = useState(0);
  const last = page === PAGES.length - 1;

  const finish = async () => {
    await markOnboardingSeen();
    if (replay) {
      if (router.canGoBack()) router.back();
      else router.replace('/');
      return;
    }
    router.replace('/');
  };

  const next = () => {
    if (last) {
      void finish();
      return;
    }
    const to = page + 1;
    setPage(to);
    scroll.current?.scrollTo({ x: to * width, animated: true });
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top', 'left', 'right', 'bottom']}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.sm }}>
        <Text style={type.brand}>{PAGES[page].kicker}</Text>
        <Pressable accessibilityRole="button" onPress={finish} hitSlop={10}>
          <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.muted }}>건너뛰기</Text>
        </Pressable>
      </View>

      <ScrollView
        ref={scroll}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        style={{ flex: 1 }}
      >
        {PAGES.map((p) => (
          <View key={p.title} style={{ width, paddingHorizontal: space.xl, paddingTop: space.xl }}>
            <Text style={{ fontFamily: fonts.serif, fontSize: 30, lineHeight: 42, color: colors.ink }}>{p.title}</Text>
            <Text style={[type.body, { marginTop: space.md, color: colors.muted, lineHeight: 26 }]}>{p.body}</Text>

            <View style={{ flex: 1, justifyContent: 'center', paddingVertical: space.xl }}>
              {p.kind === 'talk' ? <TalkArt /> : null}
              {p.kind === 'genre' ? <GenreArt /> : null}
              {p.kind === 'cover' ? <CoverArt /> : null}
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={{ paddingHorizontal: space.xl, paddingBottom: space.lg }}>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginBottom: space.lg }}>
          {PAGES.map((p, i) => (
            <View
              key={p.title}
              style={{
                width: i === page ? 22 : 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: i === page ? colors.accent : colors.line,
              }}
            />
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={next}
          style={({ pressed }) => ({
            height: 54,
            borderRadius: radius.pill,
            backgroundColor: colors.accent,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Text style={{ fontFamily: fonts.sansBold, fontSize: 16, color: colors.white }}>{last ? '시작하기' : '다음'}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function Bubble({ side, children }: { side: 'left' | 'right'; children: string }) {
  const left = side === 'left';
  return (
    <View
      style={{
        alignSelf: left ? 'flex-start' : 'flex-end',
        maxWidth: '85%',
        backgroundColor: left ? colors.white : colors.tint,
        borderWidth: left ? 1 : 0,
        borderColor: colors.line,
        borderRadius: radius.lg,
        paddingHorizontal: space.md,
        paddingVertical: space.sm,
        marginBottom: space.sm,
      }}
    >
      {left ? <Text style={[type.small, { color: colors.accent, marginBottom: 2 }]}>글로</Text> : null}
      <Text style={{ fontFamily: fonts.sans, fontSize: 14, lineHeight: 21, color: colors.ink }}>{children}</Text>
    </View>
  );
}

function TalkArt() {
  return (
    <View>
      <Bubble side="left">{'그날 포차에서, 지우는 어떤 표정이었어요?'}</Bubble>
      <Bubble side="right">{'웃기 전에 꼭 “아 진짜”라고 했어. 그날도 그랬고.'}</Bubble>
      <Bubble side="left">{'그 말을 들었을 때 제일 먼저 스친 생각은요?'}</Bubble>
      <View style={{ marginTop: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line }}>
        <Text style={[type.small, { color: colors.accent }]}>3개만 답해도</Text>
        <Text style={[type.label, { marginTop: 2 }]}>첫 장의 재료가 모입니다</Text>
      </View>
    </View>
  );
}

function GenreArt() {
  return (
    <View style={{ gap: space.md }}>
      <View style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space.md }}>
        <Text style={[type.label, { fontFamily: fonts.sansBold }]}>소설 · 설정 시트</Text>
        <Text style={[type.small, { marginTop: space.xs }]}>세계관 · 인물 3 · 미회수 떡밥 4</Text>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: space.sm }}>
          {['1장', '5장', '12장', '20장'].map((c, i) => (
            <View key={c} style={{ flex: 1, height: 28, borderRadius: 6, backgroundColor: i < 2 ? colors.accent : colors.tint, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.sansBold, fontSize: 10, color: i < 2 ? colors.white : colors.accent }}>{c}</Text>
            </View>
          ))}
        </View>
      </View>
      <View style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space.md }}>
        <Text style={[type.label, { fontFamily: fonts.sansBold }]}>편지 · 실제 기억</Text>
        <Text style={[type.small, { marginTop: space.xs }]}>받는 사람 연인 · 반말 · 둘만 아는 장소 2</Text>
        <Text style={{ fontFamily: fonts.serifRegular, fontSize: 13, lineHeight: 21, color: colors.ink, marginTop: space.sm }} numberOfLines={2}>
          “지우야. 웃기 전에 꼭 ‘아 진짜’라고 하던 너라서…”
        </Text>
      </View>
    </View>
  );
}

function CoverArt() {
  const swatches = [
    ['#1F2A44', '#E8D9B5'],
    ['#F4EFE6', '#2E3A3F'],
    ['#D85A3A', '#FFFFFF'],
    ['#0F3D3E', '#F1EDE4'],
    ['#111111', '#F5C518'],
    ['#F7E7DE', '#5A3A31'],
  ];
  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {swatches.map(([bg, fg], i) => (
          <View
            key={i}
            style={{
              width: '30%',
              aspectRatio: 0.7,
              backgroundColor: bg,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: colors.line,
              justifyContent: 'flex-end',
              padding: 8,
            }}
          >
            <View style={{ height: 3, width: '70%', backgroundColor: fg, opacity: 0.9 }} />
            <View style={{ height: 3, width: '45%', backgroundColor: fg, opacity: 0.6, marginTop: 3 }} />
          </View>
        ))}
      </View>
      <View style={{ marginTop: space.lg, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: space.md }}>
        <Text style={[type.small, { color: colors.accent }]}>저녁 8시</Text>
        <Text style={[type.label, { marginTop: 2 }]}>「열두 시의 편의점」 5장에서 멈춰 있어요</Text>
        <Text style={[type.small, { marginTop: 2 }]}>“바구니에 남은 장갑 한 짝은 어떻게 되었나요?”</Text>
      </View>
    </View>
  );
}
