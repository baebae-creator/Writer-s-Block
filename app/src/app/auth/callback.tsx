import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Button, Screen } from '../../components/ui';
import { completeSocialLogin } from '../../lib/socialAuth';
import { supabase } from '../../lib/supabase';
import { space, type } from '../../lib/theme';

/**
 * 소셜 로그인 콜백 (gyeongheom://auth/callback).
 * 보통은 sign-in 화면의 로그인 창(WebBrowser)이 결과를 직접 받아 처리하고,
 * 앱이 꺼진 상태에서 링크로 앱이 열렸을 때만 이 화면이 세션을 만든다.
 */
export default function SocialCallback() {
  const router = useRouter();
  const started = useRef(false);
  const [message, setMessage] = useState<string | null>('로그인 처리 중입니다…');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          setMessage(null);
          return;
        }
        const url = await Linking.getInitialURL();
        if (!url) {
          setMessage('로그인 정보를 찾지 못했습니다. 다시 로그인해 주세요.');
          setFailed(true);
          return;
        }
        await completeSocialLogin(url);
        setMessage(null);
      } catch (e) {
        setMessage(e instanceof Error ? e.message : '로그인에 실패했습니다. 다시 시도해 주세요.');
        setFailed(true);
      }
    })();
  }, []);

  return (
    <Screen scroll={false}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        {message ? (
          <>
            {!failed ? <ActivityIndicator style={{ marginBottom: space.md }} /> : null}
            <Text style={[type.small, { textAlign: 'center', marginBottom: space.lg }]}>{message}</Text>
            {failed ? <Button label="로그인 화면으로" onPress={() => router.replace('/sign-in')} /> : null}
          </>
        ) : null}
      </View>
    </Screen>
  );
}
