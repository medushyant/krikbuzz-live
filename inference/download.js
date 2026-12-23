// Pin both the repository revision and the model bytes. The weights stay outside Git.
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { rename, rm } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'

const url =
  'https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/09816acd5d99df7be770d85ea30822623dab342c/SmolLM2-135M-Instruct-Q4_K_M.gguf'
const digest = '2e8040ceae7815abe0dcb3540b9995eaa1fa0d2ca9e797d0a635ae4433c68c2d'
const path = new URL('small.gguf', import.meta.url)
const temp = new URL('partial.gguf', import.meta.url)
for (let i = 1; i <= 3; i++) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(120000) })
    if (!response.ok) throw Error('HTTP ' + response.status)
    const hash = createHash('sha256')
    const data = Readable.fromWeb(response.body)
    data.on('data', (chunk) => hash.update(chunk))
    await pipeline(data, createWriteStream(temp))
    if (hash.digest('hex') !== digest) throw Error('Unexpected model checksum')
    await rename(temp, path)
    break
  } catch (e) {
    await rm(temp, { force: true })
    console.warn('Model download failed on attempt', i, e.message)
    if (i === 3) process.exitCode = 1
    else await new Promise((resolve) => setTimeout(resolve, 1500 * i))
  }
}
