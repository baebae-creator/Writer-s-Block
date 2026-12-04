"""한글 폰트 찾기. 패키지에 나눔명조·나눔고딕(OFL)을 함께 넣어 두었고,
없으면 GitHub(google/fonts)에서 받아 데이터 폴더에 저장한다."""

from __future__ import annotations

import urllib.request
from pathlib import Path

from . import store

FONT_FILES = {
    "myeongjo": "NanumMyeongjo-Regular.ttf",
    "myeongjo_bold": "NanumMyeongjo-Bold.ttf",
    "myeongjo_xbold": "NanumMyeongjo-ExtraBold.ttf",
    "gothic": "NanumGothic-Regular.ttf",
    "gothic_bold": "NanumGothic-Bold.ttf",
    "gothic_xbold": "NanumGothic-ExtraBold.ttf",
}
_URL = "https://raw.githubusercontent.com/google/fonts/main/ofl/{folder}/{file}"


def font_path(key: str) -> str:
    fname = FONT_FILES[key]
    bundled = Path(__file__).parent / "fonts" / fname
    if bundled.exists():
        return str(bundled)
    cache = store.home() / "fonts" / fname
    if not cache.exists():
        cache.parent.mkdir(parents=True, exist_ok=True)
        folder = "nanummyeongjo" if "Myeongjo" in fname else "nanumgothic"
        urllib.request.urlretrieve(_URL.format(folder=folder, file=fname), cache)
    return str(cache)
