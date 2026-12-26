# Krikbuzz Live

[Watch a live match](https://krikbuzz-live-u7qq.onrender.com) · [Scorer readiness](https://krikbuzz-live-u7qq.onrender.com/api/ready) · [Public test results](docs/TESTING.md#public-check-on-27-december-2026)

Follow a simulated T10 chase, call the next over and ask the scorekeeper a question. Mumbai Kites and Jaipur Suns play back-to-back fixtures in the `demo` match room. Every delivery has a permanent sequence number, including wides and no-balls.

![Desktop view with the score, ball-by-ball calls, predictions and match questions](docs/match.png)

[Phone view](docs/mobile.png) · [Run chart](docs/overs.png) · [Architecture and trade-offs](ARCHITECTURE.md) · [Deployment](docs/DEPLOY.md) · [Test scenarios](docs/TESTING.md)

## Try the live match

1. Open the match in a private window. Wait for **Connected** and a new delivery. Pause commentary and watch the score continue, then resume. On a phone use **Coverage** for commentary and **Ask & chat** for questions.
2. Select **Run chart** to compare the overs. Pick a bar to see the bowler, each ball and the running score. **Latest over** follows the action again. The chart includes extras and resets with each innings.
3. Ask **Who is the top scorer?** and compare the answer with the scorecard for that innings. A new delivery can change the leader. Ask **Who will win tomorrow?** to check how the app handles a question beyond the scorebook.
4. Choose **Sign in → Try as a demo fan**. Pick a range in **Predict the over** before the first delivery of the next over. Even a wide closes that window. If the final over is underway, wait for the next innings. Check the leaderboard after settlement.

[See the API contract and replay checks](docs/TESTING.md). On 27 December, 50 observers received all 200 measured updates in order. The slowest took 99 ms. [Verify the current top scorer](scripts/verify-innings.js) against the stored deliveries without signing in.

## Hosted demo

The Linux container runs [SmolLM2-135M-Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct) on CPU with [quantized weights](https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF). It selects a commentary style, chooses how much score context to include in replies, prioritizes an innings highlight and classifies chat. Cricket arithmetic and access control stay in application code. During an inference timeout the feed keeps moving with a scorebook line.

The [free Render service](https://render.com/docs/free) can take time to wake. It has temporary storage. Matches, accounts and predictions reset after a cold start or redeployment. Use the demo fan or fictional test details.

## Local setup

Use Node.js 24 or newer and npm. One process serves both the mobile client and API. The default address is [localhost on port 3000](http://127.0.0.1:3000).

```sh
npm ci
cp -n .env.example .env
npm start
```

Keep an existing private `.env` if you already configured one. SQLite is created under `data/`. The default configuration runs the game without credentials, using scorebook templates and a basic word filter. For **LLM features** choose one of the options below and restart Node.

- For the same embedded model on Linux x64 with glibc, use the Dockerfile or run the [embedded setup](docs/DEPLOY.md#embedded-cpu-model).
- Connect a model by setting `LLM_URL` to an OpenAI-compatible chat completions endpoint, `LLM_MODEL` to the model identifier and `LLM_API_KEY` in your private environment if required.
- Run the optional [Qwen2.5-0.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct) server locally. It uses Python 3.12 and downloads weights on first use. Run it in a separate terminal.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r scripts/requirements.txt
.venv/bin/python scripts/local_model.py
```

For the local server put these values in `.env`.

```ini
LLM_URL=http://127.0.0.1:8851/v1/chat/completions
LLM_MODEL=Qwen/Qwen2.5-0.5B-Instruct
```

Run `npm run test:model` to check actual responses. A star on a ball marks a line selected by the model. The footer indicates the configured mode. The server can fall back per delivery.

## Test logins

- **Spectator** — Open the page in a private window. Scores, questions, standings and chat history work without registration.
- **Fan** — Select **Sign in → Try as a demo fan**. This provisions a separate account and random password in the browser. To test repeat logins, use **Create an account** with a unique email and a password of at least eight characters. No inbox verification is required. Names and chat messages are public.
- **Scorer** — Set a unique `ADMIN_PASSWORD` of at least 14 characters on your own server and restart it. Sign in as `admin@krikbuzz.invalid`. Only the scorer can advance a delivery with the simulate endpoint. Admin login is disabled by default. No privileged password is published.

## Feature status

| Capability | Implementation and limits |
| --- | --- |
| Accounts | Fan signup, login, revocable bearer sessions and server-side roles |
| Ball feed | SQLite event log, legal overs, chase targets, strike, extras and a new ball every 2.5 seconds |
| Realtime | WebSocket replay, deduplication and live fan-out. Local 50-client test included |
| Predictions | One pick per fan per over, 10/3/0 scoring, live top 100 by total points |
| Fan chat | Delivery to the room, five accepted messages per rolling ten seconds per user, abuse rejection and optional LLM moderation |
| Match intelligence | LLM selects grounded commentary and responses. Unknown questions are refused. Recaps select three facts after an innings |
| Product | Mobile layout, keyboard controls, filterable commentary, pause, live status and offline scorecard |
| Multiple processes | Optional Redis relay between two processes sharing one local SQLite file |
| Browser extras | Voice input on supported browsers. Wicket alerts while connected, with permission. Background Web Push is not implemented |

### Checks

```sh
npm test
npx playwright install chromium
npm run test:ui
npm run test:load -- http://127.0.0.1:3000
npm run test:model
```

The last two commands need a running match server and a configured model respectively. Set `TEST_REDIS_URL` to an isolated Redis instance for the optional two-hub test. The load test uses synchronized clocks and should only be run against your own instance. See [the scenarios](docs/TESTING.md) for expected results.

## AI usage log

| Stage | Assistance | How it was checked |
| --- | --- | --- |
| Implementation | OpenAI Codex helped translate the brief into the simulator, storage, HTTP and WebSocket code, browser UI, tests and documentation. | Tests check ball arithmetic, replay order, role enforcement, scoring, rate limits and browser journeys. |
| Runtime | The hosted SmolLM2 model and optional Qwen service select phrasing or facts and classify chat. | A first direct-copy prompt failed on small-model output. The server now accepts bounded choices only. Tests feed it invented figures and check the stored score wins. |
| Operational boundary | Code calculates all statistics, handles accounts, settles picks and orders events. | No model can write a score, run SQL, award points or change a role. |

The teams, players and match engine were created for this project. ImageGen produced the stadium illustration. The scoreboard and run chart are rendered separately from the actual simulation events. Inter and Barlow Condensed are served from their Fontsource packages. Dependency versions are in the lockfile. No external match feed is required.
