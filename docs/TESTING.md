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
- `npm run test:ui` starts a disposable in-memory server on port 3258. Chromium exercises signup, chat, prediction, keyboard dismissal, offline reload, mobile widths, demo entry, over selection, and automated accessibility scans. The run chart check compares the delivery sequence and tally with the scoreboard in the same browser frame. Test a real screen reader and microphone separately.
- `npm run test:model` queries a running language model with known deliveries. It checks generated choices, moderation examples and a three-item recap. The test uses synthetic inputs only.
- `npm run test:load -- http://127.0.0.1:3000` listens for four consecutive live deliveries on 50 sockets, records 200 timings, disconnects one observer and replays two missed balls before receiving another live one. It rejects duplicates, gaps and latency of one second or more. Clock skew changes the measurement.

## Manual edge cases

1. On one page choose a range for the upcoming over. Submit another pick with the same token. Only one row should exist. After six legal balls verify 10 for a direct hit, 3 for a neighbour or 0 otherwise.
2. Pause commentary. The live score should continue. Resume and compare the sequence with the HTTP history. Disconnect and reload offline, then reconnect.
3. Ask “Who is the top scorer?” Cross-check the batting table at the returned sequence. Ask “Who will win tomorrow?” and expect a refusal.
4. Stop a configured model. Ball delivery should continue with scorebook text. A message requiring unavailable classification should receive 503. Restart inference and verify that model calls resume.
5. Turn on wicket alerts in a supported browser. Keep the page open and wait for a wicket. Voice recognition and notifications depend on browser permissions and secure context.

## Public check on 27 December 2026

The [innings check](../scripts/verify-innings.js) reads the current snapshot, asks for the top scorer, then fetches deliveries from the start of that innings. It stops at the answer's sequence number, even when another ball arrives during inference. It independently adds batting runs, extras, wickets and legal balls and verifies each score, over and run rate. A question about the future must be refused.

```sh
node scripts/verify-innings.js https://krikbuzz-live-u7qq.onrender.com
```

At sequence 10,694, the check counted 61 runs for one wicket over 32 legal balls. Arjun Soni led with 43, matching the model-selected answer. A separate run of the fan-out script received all 200 updates on 50 connections with a 99 ms maximum and successful replay. Results vary with the network and server load.

| Area | Implementation | Repeatable check |
| --- | --- | --- |
| Identity and roles | [Auth](../src/auth.js) and [routes](../src/server.js) | [HTTP and permissions](../test/api.test.js) |
| Scoring, prediction locks and settlement | [Rules](../src/cricket.js) and [storage](../src/store.js) | [Scorebook](../test/cricket.test.js) and [API](../test/api.test.js) |
| Fan-out and catch-up | [WebSocket hub](../src/hub.js) | [50 observers](../scripts/fanout.js) and [local Redis relay](../test/redis.test.js) |
| Chat, moderation and questions | [Model choices](../src/ai.js) | [Grounding and classifier](../test/grounding.test.js) and [API](../test/api.test.js) |
| Phone, keyboard and offline use | [Web client](../public/index.html) | [Browser tests](../e2e/match.spec.js) |

## Public check on 26 December 2026

The [live match](https://krikbuzz-live-u7qq.onrender.com/) was checked against [application revision 5fc3664](https://github.com/medushyant/krikbuzz-live/commit/5fc3664). The screenshots show the [desktop match centre](match.png) and [390 px phone layout](mobile.png). A fresh browser connected as a spectator, received a top-scorer answer and fit the phone viewport without horizontal page scrolling.

| Check | Observed result |
| --- | --- |
| [WebSocket fan-out](../scripts/fanout.js) | 50 clients × 4 consecutive balls. All 200 updates arrived in order. The 95th percentile was 100 ms and the maximum was 143 ms. The disconnected observer replayed two missed balls and rejoined the live feed. |
| Delivery history | Recounted runs from bat runs and extras, wickets and legal deliveries within each fixture and innings for sequences 1–683. Stored scores and overs agreed. The longest observed interval between consecutive balls was 2,577 ms. |
| Grounding | All 683 sampled deliveries had commentary marked as model-selected. The leading scorer at sequence 683 agreed with the batting totals. The app declined an unsupported question about a future result. |
| Local regression | 17 server tests passed with the optional two-hub Redis case enabled. Five Chromium tests passed, including the phone, offline and accessibility checks. |

To repeat the score check, use the history endpoint above with `since=0`. Group by fixture and innings. Add extras to the team score only. A wide or no-ball advances the sequence without advancing the legal count. To verify an answer, stop counting at the sequence in the response. A later snapshot may include newer deliveries.

The latency figures use the server event timestamp and the client receipt time. They depend on clock alignment, network path and the particular run. The two-hub test ran locally. The public demo uses a single instance and may lose its database on restart.

## Public check on 23 December 2026

The [hosted web image](https://krikbuzz-live-u7qq.onrender.com) ran [revision 6210751](https://github.com/medushyant/krikbuzz-live/commit/6210751). One run from a single machine measured 50 WebSocket observers across four consecutive balls. All 200 events arrived in order, with p95 of 140 ms and a maximum of 312 ms. Replay and resumption passed. This measurement includes network time and depends on clock alignment. It cannot establish performance under larger loads.

A new Chromium session on a 390 px viewport joined as a demo fan, asked for the leading scorer, loaded a cached scorecard offline and reconnected. The public snapshot showed 22 of 22 stored calls selected by the model in one sample. A separate question returned a model-selected answer for the top scorer. Local checks passed 15 server tests including the two-hub Redis relay and four browser tests with embedded inference enabled.

Two failures changed the design. First, a numeric moderation prompt rejected a normal cheer. The current classifier uses labelled examples and constrained text outputs, with an independent blocklist for direct abuse. Second, the first public CPU deployment loaded its model but fell back on all 26 sampled deliveries. Reusing prompt prefixes and sending only the fields required for style selection restored model responses. Check actual stored sources as well as the readiness flag.
