import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, ErrorText, Field, Screen, Title } from '../components/ui';
import { EXPORT_URL } from '../lib/exportFiles';
import { supabase } from '../lib/supabase';
import { space, type } from '../lib/theme';

// MVP 로그인: 이메일 + 비밀번호. (구글·애플 로그인은 스토어 출시 전에 추가)
export default function SignIn() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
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

  return (
    <Screen>
      <View style={{ marginTop: space.xxl * 2 }}>
        <Title sub="당신의 경험이 한 권의 책이 됩니다">경험서재</Title>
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
      <Button label={mode === 'in' ? '로그인' : '가입하기'} onPress={submit} loading={busy} />
      {mode === 'in' ? (
        <Text onPress={resetPassword} style={[type.small, { textAlign: 'center', marginTop: space.md, textDecorationLine: 'underline' }]}>
          비밀번호를 잊었어요
        </Text>
      ) : null}
      <Button
        variant="secondary"
        style={{ marginTop: space.md }}
        label={mode === 'in' ? '처음이에요 · 가입하기' : '이미 계정이 있어요 · 로그인'}
        onPress={() => setMode(mode === 'in' ? 'up' : 'in')}
      />
    </Screen>
  );
}
