# Testing the match room

Substitute `demo` for `:id`. POST bodies are JSON. The auth endpoints return a token and public user fields. Protected routes require `Authorization: Bearer <token>`.

| Request | Expected result |
| --- | --- |
| GET /api/health | Only `{"status":"ok"}` |
| POST /api/auth/signup | Send email, password and name. The server always creates a fan |
| POST /api/auth/login | Send email and password. A wrong password fails |
| GET /api/matches | The matches list includes a snapshot, current seq and nextPrediction |
| GET /api/matches/:id/balls?since=42 | Every delivery after 42 through the request's initial high-water mark |
| GET /api/matches/:id/snapshot | Current innings plus teams, recent messages, standings and the latest recap |
| WS /ws?matchId=demo&since=42 | Replayed then live ball events. Ignore other event types when tracking seq |
| POST /api/matches/:id/predictions | Send innings, over and bucket from the current window. Optional fixture protects against stale requests. Duplicate or late picks return 409 |
| GET /api/matches/:id/leaderboard | Totals, scored overs and exact picks |
| POST /api/matches/:id/chat | Send text. An abusive post returns 422 and a sixth accepted-message attempt inside ten seconds returns 429 |
| POST /api/matches/:id/ask | Send question. Response includes answer, source and the sequence used |
| POST /api/matches/:id/simulate | An authenticated fan receives 403. An admin advances one delivery |

## Reconnecting to a match

Save the last applied ball's `seq`, including wides and no-balls. Pass it once as `since`. HTTP defaults to the entire history and WebSocket defaults to live updates. At the latest sequence, HTTP returns an empty list and the socket waits for the next ball. Both routes reject repeated, malformed or future cursors with HTTP 400 before streaming. After a storage reset, fetch a fresh snapshot and reconnect from its last sequence.

The [replay tests](../test/api.test.js) also stop the scorer, reopen its SQLite file and compare a full 128-ball page over HTTP and WebSocket, followed by a live no-ball and four. This tests a restart with retained storage. Free hosting can lose the file.

## Reproducible checks

- `npm test` runs the scoring, auth, settlement, replay, grounding and HTTP tests. For a second hub start an isolated Redis server and use `TEST_REDIS_URL=redis://127.0.0.1:6379 npm test`. The Redis case is skipped without this variable.
- `npm run test:ui` starts a disposable in-memory server on port 3258. Chromium exercises signup, chat, prediction, keyboard dismissal, offline reload, mobile widths, demo entry and an automated accessibility scan. Test a real screen reader and microphone separately.
- `npm run test:model` queries a running language model with known deliveries. It checks generated choices, moderation examples and a three-item recap. The test uses synthetic inputs only.
- `npm run test:load -- http://127.0.0.1:3000` listens for four consecutive live deliveries on 50 sockets, records 200 timings, disconnects one observer and replays two missed balls before receiving another live one. It rejects duplicates, gaps and latency of one second or more. Clock skew changes the measurement.

## Manual edge cases

1. On one page choose a range for the upcoming over. Submit another pick with the same token. Only one row should exist. After six legal balls verify 10 for a direct hit, 3 for a neighbour or 0 otherwise.
2. Pause commentary. The live score should continue. Resume and compare the sequence with the HTTP history. Disconnect and reload offline, then reconnect.
3. Ask “Who is the top scorer?” Cross-check the batting table at the returned sequence. Ask “Who will win tomorrow?” and expect a refusal.
4. Stop a configured model. Ball delivery should continue with scorebook text. A message requiring unavailable classification should receive 503. Restart inference and verify that model calls resume.
5. Turn on wicket alerts in a supported browser. Keep the page open and wait for a wicket. Voice recognition and notifications depend on browser permissions and secure context.

## Public check on 23 December 2026

The [hosted web image](https://krikbuzz-live-u7qq.onrender.com) ran [revision 6210751](https://github.com/medushyant/krikbuzz-live/commit/6210751). One run from a single machine measured 50 WebSocket observers across four consecutive balls. All 200 events arrived in order, with p95 of 140 ms and a maximum of 312 ms. Replay and resumption passed. This measurement includes network time and depends on clock alignment. It cannot establish performance under larger loads.

A new Chromium session on a 390 px viewport joined as a demo fan, asked for the leading scorer, loaded a cached scorecard offline and reconnected. The public snapshot showed 22 of 22 stored calls selected by the model in one sample. A separate question returned a model-selected answer for the top scorer. Local checks passed 15 server tests including the two-hub Redis relay and four browser tests with embedded inference enabled.

Two failures changed the design. First, a numeric moderation prompt rejected a normal cheer. The current classifier uses labelled examples and constrained text outputs, with an independent blocklist for direct abuse. Second, the first public CPU deployment loaded its model but fell back on all 26 sampled deliveries. Reusing prompt prefixes and sending only the fields required for style selection restored model responses. Check actual stored sources as well as the readiness flag.
