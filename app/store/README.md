# 스토어 이미지

| 파일 | 용도 | 크기 |
|---|---|---|
| ios/01~06_*.png | App Store 스크린샷 (6.9형) | 1290 × 2796 |
| ios/app_icon_1024.png | App Store 아이콘 | 1024 × 1024 |
| android/01~06_*.png | Google Play 휴대전화 스크린샷 | 1080 × 1920 |
| android/app_icon_512.png | Google Play 아이콘 | 512 × 512 |
| android/feature_graphic_1024x500.png | Google Play 그래픽 이미지 | 1024 × 500 |

- 아이콘 원본: `assets/source/icon.svg` (Canva 시안을 벡터로 옮김). 앱 아이콘·안드로이드 적응형·스플래시는 이 파일에서 만든다.
- 스크린샷은 실제 앱 컴포넌트(예시 데이터)를 3배 해상도로 캡처했다. 다시 만들 때는
  `store-preview.tsx.txt`를 `src/app/store-preview.tsx`로 복사 → 웹으로 내보내기 → `/store-preview?s=create` 등 캡처 → 파일 삭제.
- 문구를 바꾸면 스크린샷을 다시 만든다. 예시 데이터는 실존 인물·책이 아닌 예시다(저자명은 본인·가족 예시).
