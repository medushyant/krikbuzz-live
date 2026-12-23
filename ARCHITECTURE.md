# How a delivery reaches a fan

```mermaid
flowchart LR
  Timer[2.5 s timer] --> Scorer[Single scorer]
  Fan[Phone or browser] -->|HTTP| API[Express API]
  API -->|admin only| Scorer
  Scorer -->|transaction| DB[(SQLite WAL)]
  API <--> DB
  Scorer -->|after commit| Hub[WebSocket hub]
  DB -->|cursor replay| Hub
  Hub -->|ball and updates| Fan
  Scorer -.->|async| AI[Constrained LLM adapter]
  API <-->|ask and moderate| AI
  AI -->|approved lines| DB
  AI -->|commentary and recap| Hub
  Hub <-->|optional| Redis[(Redis pub/sub)]
  Redis <--> Replica[Second hub]
  DB -->|same host| Replica
```

## Data model

One permanent match room, `demo`, contains successive T10 fixtures. The fixture number separates repeated innings and overs. A multi-room version would include a match ID in each table key and channel.

| Table | Key | Contents |
| --- | --- | --- |
| users | id, unique email | Display name, salted scrypt digest, role |
| sessions | token digest | User reference and seven-day expiry |
| balls | seq | Fixture, innings and JSON delivery with post-ball score, strike and commentary source |
| picks | uid, fixture, innings, over | Run bucket and nullable awarded points |
| messages | id | Sender ID, text, timestamp. Index on sender and time for the rolling cap |
| summaries | fixture, innings | Three selected facts and their source |

The last stored delivery is enough to resume scoring after a restart. A wide or no-ball adds one extra without consuming a legal ball. Six legal deliveries complete an over. The rate uses runs times six divided by legal balls. A wicket means bowled in this simulation. A free hit excludes that outcome. Byes, run-outs and rain adjustments are outside this simplified model.

## Concurrency and recovery

1. `BEGIN IMMEDIATE` serializes a pick against the first delivery. The server derives the open window again while holding the write lock. A composite primary key rejects duplicates. Overs start at one in requests. The display uses completed overs followed by the ball position.
2. The scorer commits the delivery and settles the actual over atomically. A correct range earns 10, an adjacent range 3 and the opposite range 0. The last partial over counts. An unplayed future pick is voided if the chase ends early.
3. The hub emits the committed ball immediately. Each socket stores its own cursor. While replaying, it reads pages of 128 rows in ascending order, yielding between pages. The live path skips a socket still replaying. Each page sees newer committed rows. Switching back happens synchronously after a short page. A sequence gap triggers another read. Above 512 KiB of pending socket data the reader waits before fetching more.
4. A returning browser sends the last accepted sequence. A duplicate is ignored. A gap triggers reconnection. Chat and standings refresh from a snapshot. The service worker caches static assets only. Local storage holds a scorecard without account, chat or token data.
5. Redis relays committed events between processes. Each ignores its own publications and checks for missed balls every 400 ms. The secondary runs with `REPLICA=true` and cannot simulate. Both processes must see the same local file. Pub/sub alone cannot replace a durable log.

## Boundaries around AI

The server sends outcomes and verified text options for commentary. A model can select a phrase but cannot introduce a new number. Commentary updates reference a specific sequence. Q&A recognizes supported questions about the current innings, computes the relevant fact from stored balls and asks the model to select a concise or contextual version. Unsupported or compound requests receive a refusal. The snapshot sequence accompanies the answer. Model timeouts preserve a factual scorebook line. Chat handles obvious abuse locally and asks the configured model to classify other messages. An inconclusive configured classifier blocks publication with 503. The quota is checked again after classification to prevent concurrent sends from racing.

The embedded CPU adapter uses four independent llama.cpp sequences, one per task. It reuses the common prefix within each sequence and replaces the unmatched suffix on each request. The model receives the delivery outcome and innings phase for commentary, the supported question for answer style, and five numeric summaries for the lead highlight. A grammar restricts its choice. The two supporting recap facts are filled in by code. A separate classification prompt uses examples and two allowed labels. At most four requests run or wait. Expired work returns no selection. The delivery log never waits on inference.

A remote provider receives chat text, supported questions and public match facts. Account email, password and bearer tokens stay out of prompts. The local inference option keeps prompts on the host. Moderation can make mistakes, especially on slang and multilingual text.

## What changes at 100,000 fans

The first pressure points are socket memory, per-process file descriptors, TLS bandwidth and event-loop lag during fan-out. A 700-byte event sent to 100,000 sockets is about 70 MB before transport overhead. Simultaneous reconnects amplify database reads. One Node process and synchronous SQLite are deliberate small-deployment choices.

For a larger service, partition sockets by match across gateways, move the authoritative log to a shared transactional database, elect one fenced scorer per match, cache recent ranges, and publish through a durable outbox. Use jittered retry and disconnect consistently slow readers so they can resume from their cursor. Maintain incremental standings and batch writes. Track end-to-end p99 delivery delay, replay lag, queue depth, dropped connections and model timeouts. The public and local load checks measure 50 clients each.
