# Krikbuzz Live

A T10 match centre for following a simulated chase together. Mumbai Kites play Jaipur Suns, with a fresh fixture after every chase. Each ball has a permanent sequence number, including wides and no-balls.

## Scoring engine

Use Node.js 24 or later. Run `npm ci` and `npm test`. The tests cover extras, strike rotation, prediction boundaries, an all-out innings and a chase won on a wide.

The engine takes the last stored delivery and one outcome. This makes replay and recovery independent of a running timer. Overs are one-based in the prediction API. The scoreboard displays completed overs plus legal balls.

## Build log

Codex helped draft the simulator and tests from the match requirements. Cricket arithmetic and prediction points are deterministic.

## Run the match

Run `npm start` to serve the API on port 3000. It opens a SQLite file and starts one delivery every 2.5 seconds. The demo match has id `demo`. For a live check run `npm run test:load -- http://127.0.0.1:3000` in another terminal.

Use `.env.example` to configure a private `.env`. Without a model endpoint the app uses deterministic scorebook lines and basic chat filtering. With an OpenAI-compatible endpoint configured, run `npm run test:model` to exercise real inference. A local model server is available in `scripts/local_model.py`.
