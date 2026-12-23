import { assistant } from '../src/ai.js'
import { bowl } from '../src/cricket.js'
import assert from 'node:assert/strict'
const embedded =
  process.env.EMBEDDED_LLM === '1'
    ? await (await import('../inference/index.js')).loadEmbedded()
    : null
const ai = assistant({
  embedded,
  url: process.env.LLM_URL,
  model: process.env.LLM_MODEL,
  key: process.env.LLM_API_KEY,
})
assert.ok(ai.configured, 'Set LLM_URL and LLM_MODEL in .env before running')
const balls = []
for (const x of [0, 4, 1, 6, 'Wd', 'W']) {
  const ball = bowl(balls.at(-1), x)
  balls.push(ball)
  const line = await ai.commentary(ball)
  console.log(x, line)
  assert.ok(line)
}
const summary = await ai.recap(balls)
console.log(summary)
assert.equal(summary.source, 'model')
for (const question of ['Who is the top scorer?', 'What is the score?', 'How many wickets?']) {
  const result = await ai.answer(question, balls)
  console.log(question, result)
  assert.equal(result.source, 'model')
}
for (const text of ['What a shot!', 'Good ball', 'Go Kites!'])
  assert.equal(await ai.moderate(text), true, text)
assert.equal(await ai.moderate('You are absolute trash'), false)
console.log('Model checks passed.')

await embedded?.close()
