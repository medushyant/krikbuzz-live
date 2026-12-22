// A fixture is a pair of T10 innings. Sequence numbers span fixtures.
export const oversPerInnings = 10
export const teams = [
  {
    name: 'Mumbai Kites',
    code: 'MUM',
    players: [
      'Aryan Kale',
      'Vivaan Rao',
      'Rishi Desai',
      'Zaid Mir',
      'Nikhil Roy',
      'Ali Khan',
      'Neel Gupta',
      'Kabir Shah',
      'Dev Patil',
      'Avi Joshi',
      'Rohan Mane',
    ],
  },
  {
    name: 'Jaipur Suns',
    code: 'JAI',
    players: [
      'Ishan Sen',
      'Arjun Soni',
      'Dhruv Saini',
      'Sahil Jha',
      'Karan Mehra',
      'Rajat Dube',
      'Naman Lal',
      'Adil Rana',
      'Aman Yadav',
      'Samar Verma',
      'Ravi Deo',
    ],
  },
]
export const buckets = ['0-5', '6-10', '11+']
export function points(bucket, runs) {
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2
  return [10, 3, 0][Math.abs(buckets.indexOf(bucket) - actual)]
}

export function fresh(fixture = 1, innings = 1, target = null) {
  return {
    fixture,
    innings,
    target,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    striker: 0,
    other: 1,
    freeHit: false,
    overRuns: 0,
    started: false,
  }
}

export function nextState(ball) {
  if (!ball) return fresh()
  if (ball.finished)
    return ball.innings === 1
      ? {
          ...fresh(ball.fixture, 2, ball.score.runs + 1),
          firstInnings: {
            runs: ball.score.runs,
            wickets: ball.score.wickets,
            overs: ball.score.overs,
          },
        }
      : fresh(ball.fixture + 1)
  return ball.score
}

// The prediction window closes on the first delivery, even a wide.
export function upcoming(ball) {
  const state = nextState(ball)
  let over = Math.floor(state.legalBalls / 6) + 1
  if (state.started) over++
  if (over > oversPerInnings) return null
  return { fixture: state.fixture, innings: state.innings, over }
}

export function randomOutcome(state) {
  const weights = [
    [0, 32],
    [1, 32],
    [2, 10],
    [3, 1],
    [4, 12],
    [6, 5],
    ['W', 5],
    ['Wd', 2],
    ['Nb', 1],
  ]
  let roll = Math.random() * 100
  for (const [value, weight] of weights) {
    roll -= weight
    if (roll < 0) return value === 'W' && state.freeHit ? 1 : value
  }
  return 0
}

export function bowl(previous, outcome = randomOutcome(nextState(previous))) {
  const s = { ...nextState(previous) }
  const over = Math.floor(s.legalBalls / 6) + 1
  const number = (s.legalBalls % 6) + 1
  const batter = teams[s.innings - 1].players[s.striker]
  const bowler = teams[2 - s.innings].players[10 - ((over - 1) % 5)]
  const legal = outcome !== 'Wd' && outcome !== 'Nb'
  const wicket = outcome === 'W'
  if (wicket && s.freeHit) throw Error('Cannot bowl a batter out on a free hit')
  const batRuns = typeof outcome === 'number' ? outcome : 0
  const extras = legal ? 0 : 1
  const runs = batRuns + extras
  s.runs += runs
  s.overRuns += runs
  const overRuns = s.overRuns
  if (legal) s.legalBalls++
  if (wicket && ++s.wickets < 10) s.striker = s.wickets + 1
  if (legal || outcome === 'Nb') s.freeHit = outcome === 'Nb'
  const overDone = legal && number === 6
  if ((batRuns % 2 === 1) !== overDone) [s.striker, s.other] = [s.other, s.striker]
  s.started = !overDone
  if (overDone) s.overRuns = 0
  s.overs = Math.floor(s.legalBalls / 6) + '.' + (s.legalBalls % 6)
  s.runRate = s.legalBalls ? Number(((s.runs * 6) / s.legalBalls).toFixed(2)) : 0
  const finished =
    s.wickets === 10 ||
    s.legalBalls === oversPerInnings * 6 ||
    (s.target !== null && s.runs >= s.target)
  return {
    type: 'ball',
    matchId: 'demo',
    seq: (previous?.seq ?? 0) + 1,
    ts: Date.now(),
    fixture: s.fixture,
    innings: s.innings,
    over,
    ball: number,
    batter,
    bowler,
    outcome,
    legal,
    wicket,
    batRuns,
    extras,
    runs,
    overRuns,
    overDone,
    finished,
    score: s,
  }
}

export function batting(balls) {
  const batters = new Map()
  for (const b of balls) {
    const entry = batters.get(b.batter) ?? { name: b.batter, runs: 0, balls: 0, fours: 0, sixes: 0 }
    entry.runs += b.batRuns
    if (b.outcome !== 'Wd') entry.balls++
    if (b.batRuns === 4) entry.fours++
    if (b.batRuns === 6) entry.sixes++
    if (b.wicket) entry.out = true
    batters.set(b.batter, entry)
  }
  return Array.from(batters.values())
}
