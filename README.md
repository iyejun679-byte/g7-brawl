# G7 친구 난투 (온라인 11인)

한 방에 최대 11명이 들어와 싸우는 2D 난투 게임입니다. 게임 판정은 모두 서버가 합니다.

## 내 컴퓨터에서 실행
```
npm install
npm run dev      # http://localhost:3000
```

## 배포용 실행
```
npm ci
npm run build
npm start        # PORT 환경 변수를 따릅니다
```
WebSocket을 계속 열어 두는 서버라서 **인스턴스는 반드시 1개**로 두세요. 방 정보가 서버 메모리에 있어 서버가 재시작되면 진행 중인 방은 사라집니다.

## 구조
- `server/` 방, 재접속, 60Hz 게임 루프, WebSocket
- `src/net/` 통신 규격과 접속 클라이언트
- `src/game2d/brawl.ts` 11인 경기 규칙
- `src/game2d/onlineEngine.ts` 화면, 입력 예측, 보간
- `npm test` 규칙 검사와 11인 접속 검사
