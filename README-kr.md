# Practice

[English](README.md)

내 문제를 주제별로 모아 한 문제씩 또는 스크롤 보기로 풀고, 틀리거나 공부 표시한 문항을 다시 풀 수 있다. 상단 **English / 한국어** 버튼으로 화면 언어를 바꾼다. 문제와 노트 본문은 번역하지 않으며, 선택한 언어는 브라우저에 저장한다.

<img src="docs/images/practice-example-ko.png" alt="예시 문항에서 답을 고른 풀이 화면" width="600">

한글 예시 문제를 다크 모드에서 푸는 화면이다.

## 시작하기

1. GitHub에서 **Use this template**을 눌러 내 저장소를 만들고 클론한다.
2. `node full/server.mjs`를 실행하고 `http://127.0.0.1:18318`을 연다. 별도 패키지 설치는 필요 없고, 문제 목록은 비어 있다.
3. [`examples/basic/set.json`](examples/basic/set.json)을 `sets/my-first-set/set.json`으로 복사한다. 내용을 수정하고 서버를 재시작한다. `examples/`의 예제는 앱에 자동 등록되지 않는다.

## 문제 세트 작성

`sets/` 아래에 세트별 폴더를 만들고 `set.json`을 넣는다. `area`는 첫 화면에서 고르는 영역, `topic`은 영역 안의 주제, `title`은 세트 이름이다. `area`가 있는 세트가 하나라도 있으면 첫 화면에 영역 목록이 나온다. 이때 `area`를 생략한 세트는 **일반**에 모인다. 제목이나 폴더명만 바꿀 때는 세트·문항 ID를 유지하고, 수정으로 기존 답안의 의미가 달라지면 새 ID를 쓴다. 본문·보기·해설은 일반 텍스트로 작성한다. 주제마다 문제 세트를 한 목록에 표시한다. 세트 유형은 지정하지 않아도 된다. `answer`는 보기의 1부터 센 번호다. 채점하지 않는 자가점검 문제는 `answer`를 `null`로 두고 `choices`를 비워도 된다. 정답이 여러 개면 기본 `answer`를 포함해 `acceptedAnswers`에 적는다.

## 개인 파일 관리

`sets/`, `data/`, `notes/`, `media/`, 로컬 `.env` 파일은 Git에서 제외한다. `sets/`에서 추적하는 파일은 빈 폴더를 유지하는 `.gitkeep`뿐이다. 개인 문제, 정답, 풀이 기록, 노트, 음원은 이 경로에 두거나 저장소 밖에 둔다. 양식 수정은 `examples/`와 소스에 반영한다. 이미 Git이 추적 중인 파일은 `.gitignore`에 추가해도 계속 추적된다.

## 비공개 호스팅 설정

동기화를 설정하지 않으면 답안은 현재 브라우저에만 남는다. 학습 노트와 기기 간 동기화를 쓰려면 앱을 루프백에 두고 비공개 Tailscale Serve 뒤에서 실행한다. Funnel은 사용하지 않는다. `PRACTICE_SYNC_OWNER`에는 허용할 Tailscale 계정, `PRACTICE_SYNC_ORIGIN`에는 포트를 포함한 정확한 HTTPS 주소, `PRACTICE_SYNC_FILE`과 `PRACTICE_NOTEBOOK_FILE`에는 기존 비공개 폴더 안의 절대 경로를 지정한다. 서버는 Serve의 계정 헤더를 신뢰하므로 직접 노출하지 않는다. 문제 목록은 앱 접속 권한이 있는 사용자가 볼 수 있다.

듣기 자료를 쓰려면 `full/public/narration.mjs`에 `topic`, `title`, `seconds`, `file`, `loop`를 등록하고 `PRACTICE_NARRATION_DIR`에 음원 폴더를 지정한다. 음원 재생에도 같은 계정 확인을 적용한다.

`node --test`로 검증할 수 있다. 템플릿에는 앱 코드와 가상 예제만 포함하며, 기존 사용자의 콘텐츠와 배포 설정은 포함하지 않는다.
