import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';

type AuthState = { session: Session | null; loading: boolean; anonymous: boolean };

const AuthContext = createContext<AuthState>({ session: null, loading: true, anonymous: false });

// 로그인 벽이 없다. 세션이 없으면 익명 사용자로 바로 시작하고(앱을 열자마자 책을 만들 수 있다),
// 나중에 내 책장에서 구글 계정을 연결하면 같은 사용자에 계정이 붙는다(책이 그대로 남는다).
// 익명 로그인이 막힌 프로젝트라면 예전처럼 로그인 화면으로 넘어간다.
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, loading: true, anonymous: false });

  useEffect(() => {
    let alive = true;
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!alive) return;
      setState({ session, loading: false, anonymous: !!session?.user.is_anonymous });
    });

    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!alive) return;
        if (data.session) {
          setState({ session: data.session, loading: false, anonymous: !!data.session.user.is_anonymous });
          return;
        }
        const { data: anon, error } = await supabase.auth.signInAnonymously();
        if (!alive) return;
        if (error || !anon.session) {
          setState({ session: null, loading: false, anonymous: false });
          return;
        }
        setState({ session: anon.session, loading: false, anonymous: true });
      } catch {
        if (alive) setState({ session: null, loading: false, anonymous: false });
      }
    })();

    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
