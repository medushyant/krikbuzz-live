// A bounded queue shares one CPU model. A busy model must never delay the score log.
import { getLlama, LlamaCompletion } from 'node-llama-cpp'
import { fileURLToPath } from 'node:url'

export async function loadEmbedded() {
  const llama = await getLlama({
    gpu: process.platform === 'darwin' ? 'metal' : false,
    build: 'never',
  })
  const model = await llama.loadModel({
    modelPath: fileURLToPath(new URL('small.gguf', import.meta.url)),
    gpuLayers: 0,
    useMmap: true,
  })
  const context = await model.createContext({
    contextSize: 512,
    sequences: 4,
    threads: 1,
    batchSize: 64,
  })
  // Each task keeps its own prompt prefix. LlamaCompletion discards any suffix
  // that differs from the new prompt before continuing inference.
  const tasks = new Map(
    ['call', 'answer', 'recap', 'moderate'].map((k) => [
      k,
      new LlamaCompletion({ contextSequence: context.getSequence() }),
    ]),
  )
  const grammars = new Map()
  for (const n of [2, 3, 5]) {
    grammars.set(n, await llama.createGrammar({ grammar: 'root ::= [1-' + n + ']' }))
  }
  const labels = await llama.createGrammar({ grammar: 'root ::= " abusive" | " normal"' })
  const examples = [
    'Classify sports fan comments.',
    '"Wonderful play!" -> normal',
    '"You are a complete fool." -> abusive',
    '"That was a bad ball." -> normal',
    '"You are a disgrace!" -> abusive',
    '"What a beautiful six." -> normal',
  ].join('\n')
  const slots = {
    call: 'Cricket style. 1 batter, 2 bowler, 3 scoreboard. Pick a style for ',
    answer: 'Cricket reply. 1 concise, 2 include score. Question: ',
    recap: 'Pick innings highlight. 1 total, 2 batter, 3 sixes, 4 fours, 5 extras. ',
    moderate: examples + '\n',
  }
  async function choose(key, query, size, signal) {
    const moderation = key === 'moderate'
    const result = await tasks.get(key).generateCompletion(slots[key] + query, {
      maxTokens: moderation ? 4 : 1,
      temperature: 0,
      grammar: moderation ? labels : grammars.get(size),
      signal,
    })
    return result.trim()
  }
  // Prime the four immutable prefixes before accepting the first request.
  for (const [task, n] of [
    ['call', 3],
    ['answer', 2],
    ['recap', 5],
    ['moderate', 2],
  ]) {
    await choose(task, '', n, AbortSignal.timeout(30000))
  }
  let pending = 0
  let tail = Promise.resolve()
  async function run(kind, data, signal) {
    if (signal.aborted) return ''
    if (kind === 'moderate') {
      const value = await choose(kind, JSON.stringify(data.text) + ' ->', 2, signal)
      return { normal: 'SAFE', abusive: 'ABUSE' }[value] ?? ''
    }
    if (kind === 'recap') {
      const totals = data.map((x) => x.match(/\d+/)?.[0] ?? '0')
      const id = Number(await choose(kind, totals.join(',') + ' ->', 5, signal)) - 1
      if (!Number.isInteger(id) || !data[id]) return ''
      return [...new Set([id, 0, 1, 2])].slice(0, 3).join(',')
    }
    if (data.question) return choose('answer', data.question + ' ->', 2, signal)
    // Only infer the style. The scorebook always supplies the names and numbers.
    const phase = data.over >= 8 ? 'late' : 'early'
    return choose(
      'call',
      phase + ' ' + data.delivery + ' ->',
      Object.keys(data.choices).length,
      signal,
    )
  }
  function complete(kind, data, timeout) {
    if (pending >= 4) return Promise.resolve('')
    pending++
    const signal = AbortSignal.timeout(timeout)
    tail = tail
      .then(() => run(kind, data, signal))
      .catch((err) => {
        console.warn('Inference skipped', kind, err.name)
        return ''
      })
      .finally(() => pending--)
    return tail
  }
  return {
    complete,
    close: async () => {
      await tail
      await llama.dispose()
    },
  }
}
