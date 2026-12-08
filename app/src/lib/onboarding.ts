import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'glow.onboarding.v1';

export const hasSeenOnboarding = async (): Promise<boolean> => {
  try {
    return (await AsyncStorage.getItem(KEY)) === 'seen';
  } catch {
    return true; // 저장소를 못 읽으면 튜토리얼을 다시 띄우지 않는다.
  }
};

export const markOnboardingSeen = async () => {
  try {
    await AsyncStorage.setItem(KEY, 'seen');
  } catch {
    // 무시: 다음 실행에 한 번 더 보일 뿐이다.
  }
};
