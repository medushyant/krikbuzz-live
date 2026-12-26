# Deploying the demo

The web client, API and native WebSocket endpoint must share a public HTTPS origin. Use a long-running service with a writable, persistent local volume, TLS and support for HTTP upgrades on `/ws`. Leave one simulator process active. The executable starts automatically and reads the latest ball after a restart.

## Single Node service with a model endpoint

1. Build the root Dockerfile, or install Node.js 24 and run `npm ci --omit=dev`. The start command is `node src/server.js`. The platform must supply environment variables to that command.
2. Set `HOST=0.0.0.0`, `NODE_ENV=production`, the platform's `PORT` and `DB_FILE=/var/data/demo.sqlite`. Mount the persistent volume at `/var/data`. The container runs as the Node user, so the directory must be writable by that user.
3. Set `LLM_URL`, `LLM_MODEL` and any `LLM_API_KEY` in the host's secret settings. A paid API needs a budget check first. At a 2.5 second interval, commentary alone can make 34,560 requests daily. The self-hosted alternative below avoids per-call charges. Keep the model endpoint private or authenticated.
4. Enable HTTPS and proxy both HTTP and WebSockets. Set `PROXY_HOPS` only for a known number of trusted proxy hops. Do not expose an untrusted forwarding path. Probe `GET /api/health`. Choose an idle timeout above the 20-second heartbeat.
5. Optionally set a private `ADMIN_PASSWORD` for scorer testing. Avoid public admin credentials. Leave `REPLICA` false for a single server.

## Docker Compose with local inference

On a Linux host with Docker Compose and sufficient CPU, RAM and storage for the model, run the following from the repository root.

```sh
docker compose config --quiet
docker compose up --build -d
docker compose ps
curl --fail http://127.0.0.1:3000/api/health
```

Compose starts a CPU model container and a Node container. On first boot the model downloads weights. The scorebook and model cache use separate named volumes. Only the match service binds a host port on loopback. Forward your public HTTPS domain to that port using a WebSocket-capable reverse proxy. Keep the unauthenticated model process on its private network. Avoid removing the volumes when updating.

For a second WebSocket process on the same machine, configure the same absolute database path and private `REDIS_URL` for both. Set `REPLICA=true` and a different port only on the second. Use an isolated Redis deployment. Two independent disks will diverge.

## Release checks

- Open a new private window on a phone and desktop. Verify the page loads without a platform login, every delivery appears and a demo fan can join. Verify a stored ball includes `source: "model"` and ask a score question.
- Run `npm run test:load -- https://your-host.example` against your own deployment. Check reconnect behavior and clock sync. Test the API routes below the same origin.
- Restart the service. Check that the sequence continues and a test fan can sign in again. A fresh database means the volume is misconfigured.
- Verify disk growth, logs, API quotas, uptime and certificate expiry through 31 January. At 34,560 balls per day, leave several GB for the database, indexes, backups and logs. Use SQLite's online backup mechanism and test restoration. Do not commit a database copy.

## Embedded CPU model

The [hosted demo](https://krikbuzz-live-u7qq.onrender.com) runs the root Dockerfile with a single Linux x64 web service. The Docker build installs the CPU runtime and downloads a pinned GGUF file. The downloader checks its SHA-256 before moving the file into place. No API key is required. An explicit remote endpoint takes precedence in the server. The separate Compose configuration uses Qwen.

For a matching Linux x64 host with glibc and libgomp installed, run the following after the main npm install. The nested lockfile targets Linux x64.

```sh
npm ci --prefix inference --omit=optional --ignore-scripts
node inference/download.js
EMBEDDED_LLM=1 node scripts/check-model.js
EMBEDDED_LLM=1 node src/server.js
```

Render supplies its port and external hostname. On Render, Express trusts one proxy hop by default. Override PROXY_HOPS only for a verified different network path. The free demo uses ephemeral SQLite storage. For a durable installation use a persistent volume as described above. New commits to a public Git URL may require a manual deploy. Confirm the revision under Events and test a live answer before claiming model availability.

## Distinguish a running server from a moving match

Use `/api/health` for process liveness. The separate `/api/ready` endpoint reports the latest sequence, age in milliseconds, replica flag and model configuration flag. It returns HTTP 503 before the first score is stored or after the larger of 15 seconds and four scoring intervals without a ball. A fresh delivery restores HTTP 200. A configured model may still be unavailable, so check a completed commentary line separately.

### Read-only progress smoke check

A single HTTP 200 from readiness can still be a recently stopped scorer. Check that the sequence actually increases across two probes. Run this from any machine with Node.js 24; it does not create an account, advance the match, or issue model requests.

```sh
BASE_URL=http://127.0.0.1:3000 node --input-type=module <<'JS'
import { setTimeout } from 'node:timers/promises'
const url = new URL('/api/ready', process.env.BASE_URL)
async function probe() {
  const response = await fetch(url, { signal: AbortSignal.timeout(45000) })
  if (!response.ok) throw Error(`Readiness returned ${response.status}`)
  const state = await response.json()
  if (state.status !== 'ready' || !Number.isSafeInteger(state.seq) || state.seq < 1) {
    throw Error('Missing live sequence')
  }
  return state
}
const first = await probe()
await setTimeout(8000)
const second = await probe()
if (second.seq <= first.seq) throw Error(`Sequence did not advance: ${first.seq} → ${second.seq}`)
console.log(`Scorer advanced: ${first.seq} → ${second.seq}`)
JS
```

Use the public HTTPS origin in `BASE_URL` for a hosted check. If a free host is waking up or resetting, retry after it has warmed up; a lower sequence can mean a lost ephemeral database. This smoke check confirms forward progress at the sampled times, not WebSocket delivery, data persistence or working inference. Use the separate [replay and model checks](TESTING.md#reproducible-checks) for those paths.
