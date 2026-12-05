import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Button, ErrorText, Field, Screen, Title } from '../components/ui';
import { EXPORT_URL } from '../lib/exportFiles';
import { signInWithSocial, socialProviderLabel, type SocialProvider } from '../lib/socialAuth';
import { supabase } from '../lib/supabase';
import { colors, fonts, radius, space, type } from '../lib/theme';

// 로그인: 이메일 + 비밀번호, 또는 구글·카카오·페이스북 계정
const SOCIAL_STYLE: Record<
  SocialProvider,
  { background: string; text: string; border: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  google: { background: colors.white, text: colors.ink, border: colors.line, icon: 'logo-google' },
  kakao: { background: '#FEE500', text: '#191600', border: '#FEE500', icon: 'chatbubble' },
  facebook: { background: '#1877F2', text: colors.white, border: '#1877F2', icon: 'logo-facebook' },
};

const SOCIAL_ORDER: SocialProvider[] = ['google', 'kakao', 'facebook'];

function SocialButton({
  provider,
  loading,
  disabled,
  onPress,
}: {
  provider: SocialProvider;
  loading: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const look = SOCIAL_STYLE[provider];
  const say = provider === 'facebook' ? '페이스북' : socialProviderLabel[provider];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${say} 계정으로 로그인`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: look.border,
        backgroundColor: look.background,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: space.sm,
        opacity: disabled && !loading ? 0.5 : pressed ? 0.8 : 1,
      })}
    >
      {loading ? (
        <ActivityIndicator color={look.text} />
      ) : (
        <>
          <Ionicons name={look.icon} size={18} color={look.text} style={{ marginRight: space.sm }} />
          <Text style={{ fontFamily: fonts.sansMedium, fontSize: 15, color: look.text }}>
            {say}로 계속하기
          </Text>
        </>
      )}
    </Pressable>
  );
}

export default function SignIn() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [socialBusy, setSocialBusy] = useState<SocialProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 비밀번호 찾기: 재설정 메일을 보내고, 메일 링크는 출판 서버의 /auth/reset 페이지에서 새 비밀번호를 받는다
  const resetPassword = async () => {
    setError(null);
    setNotice(null);
    if (!email.includes('@')) return setError('가입한 이메일을 먼저 입력해 주세요.');
    setBusy(true);
    const { error: e } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      ...(EXPORT_URL ? { redirectTo: `${EXPORT_URL}/auth/reset` } : {}),
    });
    setBusy(false);
    if (e) return setError(e.message);
    setNotice('비밀번호 재설정 메일을 보냈습니다. 메일의 링크에서 새 비밀번호를 정한 뒤 로그인해 주세요.');
  };

  const submit = async () => {
    setError(null);
    setNotice(null);
    if (!email.includes('@') || password.length < 8) {
      setError('이메일과 8자 이상 비밀번호를 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'in') {
        const { error: e } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (e) throw e;
      } else {
        const { data, error: e } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { nickname: nickname.trim() || email.split('@')[0] },
            // 확인 메일 링크가 열릴 페이지(출판 서버). 서버 주소가 없으면 Supabase 기본값을 쓴다.
            ...(EXPORT_URL ? { emailRedirectTo: `${EXPORT_URL}/auth/confirmed` } : {}),
          },
        });
        if (e) throw e;
        if (!data.session) setNotice('확인 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인해 주세요.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const social = async (provider: SocialProvider) => {
    setError(null);
    setNotice(null);
    setSocialBusy(provider);
    try {
      await signInWithSocial(provider);
    } catch (e) {
      setError(e instanceof Error ? e.message : `${socialProviderLabel[provider]} 로그인에 실패했습니다.`);
    } finally {
      setSocialBusy(null);
    }
  };

  const working = busy || socialBusy !== null;

  return (
    <Screen>
      <View style={{ marginTop: space.xxl * 2 }}>
        <Text style={[type.brand, { marginBottom: space.sm }]}>GLOW</Text>
        <Title sub="당신의 경험이 한 권의 책이 됩니다">글로</Title>
      </View>
      {mode === 'up' ? (
        <Field label="필명" value={nickname} onChangeText={setNickname} placeholder="서재에 표시될 이름" />
      ) : null}
      <Field
        label="이메일"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="email"
        placeholder="you@example.com"
      />
      <Field
        label="비밀번호"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete={mode === 'in' ? 'password' : 'new-password'}
        placeholder="8자 이상"
      />
      <ErrorText message={error} />
      {notice ? <Text style={[type.small, { marginBottom: space.md }]}>{notice}</Text> : null}
      <Button label={mode === 'in' ? '로그인' : '가입하기'} onPress={submit} loading={busy} disabled={socialBusy !== null} />
      {mode === 'in' ? (
        <Text onPress={resetPassword} style={[type.small, { textAlign: 'center', marginTop: space.md, textDecorationLine: 'underline' }]}>
          비밀번호를 잊었어요
        </Text>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', marginVertical: space.lg }}>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
        <Text style={[type.small, { marginHorizontal: space.md }]}>또는</Text>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
      </View>

      {SOCIAL_ORDER.map((provider) => (
        <SocialButton
          key={provider}
          provider={provider}
          loading={socialBusy === provider}
          disabled={working}
          onPress={() => social(provider)}
        />
      ))}

      <Button
        variant="secondary"
        style={{ marginTop: space.md }}
        label={mode === 'in' ? '처음이에요 · 가입하기' : '이미 계정이 있어요 · 로그인'}
        onPress={() => {
          setError(null);
          setNotice(null);
          setMode(mode === 'in' ? 'up' : 'in');
        }}
        disabled={working}
      />
    </Screen>
  );
}
