import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, ErrorText, Field, Screen, Title } from '../components/ui';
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
          options: { data: { nickname: nickname.trim() || email.split('@')[0] } },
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
      <Button
        variant="secondary"
        style={{ marginTop: space.md }}
        label={mode === 'in' ? '처음이에요 · 가입하기' : '이미 계정이 있어요 · 로그인'}
        onPress={() => setMode(mode === 'in' ? 'up' : 'in')}
      />
    </Screen>
  );
}
