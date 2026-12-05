# 코롱이 노트

하루 한 장, 코롱이랑 쓰는 일기. 홈은 [코롱이 평원](https://dungsk.github.io/kolong/)이고, 업무 기록은 [코롱이 타임시트](https://github.com/dungsk/kolong-timesheet)로 분리됐다. https://dungsk.github.io/kolong-diary/

기록은 각자의 구글 드라이브(`코롱이 노트` 폴더)에만 저장된다. 서버도 DB도 없다. 명세는 [docs/SPEC.md](docs/SPEC.md).

## 실행

빌드 단계가 없다. 이 폴더가 그대로 사이트다.

```
cd C:/dev/korong-serve && py -m http.server 8773   # http://localhost:8773/kolong-diary/ (구글 로그인 허용 출처; 형제 앱과 같은 출처)
npm test                    # = node --test tests/*.test.mjs
```

`main`에 push하면 GitHub Pages가 그대로 배포한다. 배포 전에 `sw.js`의 `CACHE` 버전을 올린다(폰에 옛 파일이 남지 않게).

## 구조

```
index.html        화면 뼈대 (마크업만)
css/base.css      코롱이 앱 공통 디자인 (모든 앱에 같은 파일)
css/app.css       이 앱만의 디자인
js/config.js      클라이언트 ID, 드라이브 폴더, 컬렉션, 기분 6종, 스프라이트, 사진 한도
js/core.js        순수 로직: 날짜, 한 달 전, 연속 기록, 병합 규칙, 카드 줄바꿈  ← tests/ 가 검사
js/store.js       기기 저장(IndexedDB)과 상태. 모든 수정은 여기를 거친다   (공통 파일)
js/drive.js       구글 로그인 + 드라이브 동기화. 네트워크는 여기서만     (공통 파일)
js/ui.js          DOM 도우미, 토스트, 복사, 파일 저장                   (공통 파일)
js/bones.js       평원에 뼈다귀 보내기 (localStorage 'kolong-bones')    (공통 파일)
js/photos.js      사진 줄이기, 기기 보관, 썸네일, 드라이브 업로드(동기화 단계)
js/card.js        공유 카드 이미지 그리기
js/diary.js       쓰기(+한 달 전 오늘) · 달력 · 사진 모아보기 화면
js/app.js         탭 전환, 상태 줄, 로그인, 설정, 시작
sprites/          코롱이 원본 그림 (다시 그리지 않는다)
tests/            node 내장 테스트
tools/make_icons.py  앱 아이콘 다시 만들기
```

의존 방향은 한쪽으로만 흐른다: `config/core → store → drive → photos/card → diary → app`.
화면끼리는 서로 import하지 않는다. 화면 전환이 필요하면 `ui.nav.show()`.
저장 → 동기화 → 화면 갱신은 구독으로 잇는다: `store.onChange`(로컬 수정), `drive.onSync`(드라이브 결과).

## 고칠 때의 원칙

1. **먼저 생각하고, 가정은 적어 둔다.** 애매하면 고치기 전에 묻는다.
2. **단순하게.** 요청받은 것만 만든다. 프레임워크, 빌드 도구, 쓸지 모를 추상화를 넣지 않는다.
3. **필요한 곳만 고친다.** 관계없는 코드는 손대지 않는다. 화면 하나 고치면 그 파일 하나가 바뀌는 게 정상이다.
4. **확인할 수 있게 끝낸다.** 계산·병합·포맷 같은 규칙은 `core.js`에 순수 함수로 두고 테스트를 먼저 쓴다. 화면은 브라우저에서 직접 눌러 본다.

데이터 형식(드라이브 JSON)을 바꿀 때는 옛 형식도 읽히게 한다. 이미 쓴 일기가 있다.
