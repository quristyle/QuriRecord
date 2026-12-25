# QuriRecord

화면을 녹화하면 자동으로 확대·커서 효과·배경을 입혀 데모 영상처럼 다듬어 주는 데스크톱 녹화기입니다.

**전부 내 컴퓨터에서 동작합니다.** 계정도, 로그인도, 클라우드도 없습니다.

## 주요 기능

- 화면·창·영역 녹화 (웹캠, 마이크, 시스템 소리 선택)
- 커서 움직임을 보고 확대 구간을 자동 제안
- 커서 효과, 배경·여백·그림자, 자막, 주석, 블러
- 타임라인 편집 — 자르기, 속도 조절, 여러 클립 합치기
- MP4 · GIF 내보내기 (기기에 저장)
- 자막은 기기 안에서 생성 (whisper.cpp / Parakeet)

녹화 패널은 트레이에 상주합니다. 마이크·카메라·카운트다운·홈·설정은 트레이 아이콘을 우클릭하면 나옵니다.

## 실행

```sh
npm install
npm run dev
```

Windows에서는 `devrun.bat`을 더블클릭해도 됩니다.

## 빌드

```sh
npm run build:win
```

결과물은 `release/`에 생성됩니다 (`build:mac`, `build:linux`도 동일).

번들된 FFmpeg는 고정된 소스에서 직접 빌드한 것이어야 하며, 패키징이 이를 검증합니다. 소스 빌드는 `npm run build:ffmpeg-source`로 만듭니다 (Windows는 MSYS2 UCRT64 툴체인 필요).

## 배포

```sh
npm run release -- patch        # 또는 minor · major · --version 2.1.0
```

버전을 올려 커밋하고 `v<버전>` 태그를 푸시합니다. 나머지는 GitHub Actions(`.github/workflows/release.yml`)가 합니다 — Windows·Linux 설치 파일을 빌드해 GitHub Release에 붙이고, [jsini.co.kr 자료실](https://jsini.co.kr/ko/downloads)에 갱신을 요청합니다. macOS는 서명 인증서가 없어 빌드하지 않습니다.

올라가는 파일 (`<ver>`는 `package.json`의 `version`):

```
QuriRecord-<ver>-windows-x64.exe                 설치 프로그램
QuriRecord-<ver>-windows-x64.zip                 포터블
QuriRecord-<ver>-linux-x64.AppImage
QuriRecord-<ver>-ffmpeg-sources-windows-x64.zip  GPL 대응 소스
QuriRecord-<ver>-ffmpeg-sources-linux-x64.zip
```

자료실 화면이 이 이름 그대로 찾으므로 바꾸려면 사이트 쪽과 함께 바꿔야 합니다.

최초 1회 설정: 저장소 Secrets에 `SITE_DISPATCH_TOKEN`(quristyle/Funeralv2 쓰기 권한 PAT)을 넣습니다. 없어도 릴리스는 나가며, 자료실만 다음 배포 때 따라 올라갑니다.

## 라이선스

[AGPL-3.0](./LICENSE.md). [Recordly](https://github.com/webadderallorg/Recordly)의 포크이며, 그 원본은 [OpenScreen](https://github.com/siddharthvaddem/openscreen)입니다. 서드파티 고지는 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)를 참고하세요.
