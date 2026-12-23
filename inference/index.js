// One CPU sequence with bounded admission. A busy model must never delay the score log.
import { getLlama, LlamaChatSession, LlamaCompletion } from 'node-llama-cpp'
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
  const context = await model.createContext({ contextSize: 512, threads: 1, batchSize: 128 })
  const sequence = context.getSequence()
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
  async function moderate(text, signal) {
    const completion = new LlamaCompletion({ contextSequence: sequence })
    try {
      const answer = await completion.generateCompletion(
        examples + '\n' + JSON.stringify(text) + ' ->',
        { maxTokens: 4, temperature: 0, grammar: labels, signal },
      )
      return { normal: 'SAFE', abusive: 'ABUSE' }[answer.trim()] ?? ''
    } finally {
      completion.dispose()
      await sequence.clearHistory()
    }
  }
  let pending = 0
  let tail = Promise.resolve()
  async function run(kind, data, signal) {
    if (signal.aborted) return ''
    if (kind === 'moderate') return moderate(data.text, signal)
    const recap = kind === 'recap'
    const choices = recap ? data : Object.values(data.choices)
    const question = recap
      ? 'Which cricket fact best describes the innings?'
      : data.question
        ? 'Which answer best addresses ' + JSON.stringify(data.question) + '?'
        : 'Choose the clearest commentary for this delivery. Outcome ' + data.delivery
    const chat = new LlamaChatSession({
      contextSequence: sequence,
      systemPrompt: 'Select the best option. Respond with one number.',
    })
    try {
      const value = await chat.prompt(
        question + '\n' + choices.map((choice, i) => i + 1 + '. ' + choice).join('\n'),
        { grammar: grammars.get(choices.length), temperature: 0, maxTokens: 1, signal },
      )
      const id = Number(value) - 1
      if (!Number.isInteger(id) || !choices[id]) return ''
      if (recap) return [...new Set([id, 0, 1, 2])].slice(0, 3).join(',')
      return value
    } finally {
      chat.dispose()
      await sequence.clearHistory()
    }
  }
  function complete(kind, data, timeout) {
    if (pending >= 4) return Promise.resolve('')
    pending++
    const signal = AbortSignal.timeout(timeout)
    tail = tail
      .then(() => run(kind, data, signal))
      .catch(() => '')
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
