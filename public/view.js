function escapeText(text) {
  const p = document.createElement('p')
  p.textContent = text
  return p.innerHTML
}
export const $ = (selector) => document.querySelector(selector)
export const all = (selector) => Array.from(document.querySelectorAll(selector))
const paths = {
  radio:
    'M9 8a5 5 0 0 0 0 8m6 0a5 5 0 0 0 0-8M5.5 5a10 10 0 0 0 0 14m13 0a10 10 0 0 0 0-14M12 12h.01',
  cup: 'M6 3h12v6a6 6 0 0 1-12 0zM6 5H2q0 7 5 7m11-7h4q0 7-5 7M12 15v5m-5 1h10',
  bell: 'M5 10a7 7 0 0 1 14 0q0 4 2 7H3q2-3 2-7M10 20q2 3 4 0',
  target: 'M20 11a9 9 0 1 1-7-8m3 8a5 5 0 1 1-4-4m0 5 9-10m-4 1v4h4',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 16v-5m0-4v.4',
  pause: 'M8 5v14m8-14v14',
  play: 'M6 4v16l13-8z',
  close: 'M6 6l12 12M6 18 18 6',
  chat: 'M21 11a9 9 0 0 1-13 8l-5 2 1-6a9 9 0 1 1 17-4z',
  star: 'M10 3q1 8 9 9-8 1-9 9-1-8-8-9 8-1 8-9zM19 2v5m-2.5-2.5h5',
  arrow: 'M12 20V4m-7 7 7-7 7 7',
  send: 'M3 3l18 9-18 9 3-9zM6 12h15',
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0m-7 7v4',
}
export function icon(name) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    paths[name] +
    '"/></svg>'
  )
}
export function controls() {
  for (const el of all('[data-icon]')) el.outerHTML = icon(el.dataset.icon)
  for (const d of all('dialog')) {
    const button = document.createElement('button')
    button.className = 'icon'
    button.ariaLabel = 'Close'
    button.innerHTML = icon('close')
    button.onclick = () => d.close()
    const heading = d.querySelector('h2')
    if (!heading.id) heading.id = d.id + '-title'
    d.setAttribute('aria-labelledby', heading.id)
    d.append(button)
  }
  for (const b of all('[data-open]')) b.onclick = () => $('#' + b.dataset.open).showModal()
  for (const b of all('[data-view]'))
    b.onclick = () => {
      for (const other of b.parentElement.querySelectorAll('[data-view]')) {
        other.setAttribute('aria-pressed', String(other === b))
        $('#' + other.dataset.view).hidden = other !== b
      }
    }
}
const badges = [
  '<path fill="#48b5ff" d="M3 5 20 1l17 4v14L20 39 3 19Z"/><path fill="#184bcc" d="M6 7 20 4l14 3v11L20 35 6 18Z"/><path fill="white" d="m4 9 17 6 15-6-16 21-2-9-8-3 8-1Z"/><path fill="#84dbff" d="m21 15-1 15L36 9Z"/>',
  '<path fill="#ffce64" d="M3 5 20 1l17 4v14L20 39 3 19Z"/><path fill="#d74b29" d="M6 7 20 4l14 3v11L20 35 6 18Z"/><path fill="#ffdf78" d="m20 5 2 6 6-3-2 6 7 1-6 4 4 4-7-1-4 9-4-9-7 1 4-4-6-4 7-1-2-6 6 3Z"/><circle cx="20" cy="17" r="6" fill="#ff9123" stroke="white" stroke-width="1.5"/>',
]
function dot(outcome) {
  const cls = { W: 'wicket', Wd: 'extra', Nb: 'extra', 4: 'four', 6: 'six' }[outcome] ?? 'plain'
  return '<span class="dot ' + cls + '">' + outcome + '</span>'
}
export function scoreboard({ balls, teams, oversPerInnings }) {
  const b = balls.at(-1),
    s = b.score
  $('#fixture').textContent = 'Demo ' + String(b.fixture).padStart(2, '0')
  $('#teams').innerHTML = teams
    .map(({ name }, index) => {
      const current = index + 1 === b.innings
      const score = current
        ? '<b>' + s.runs + '/' + s.wickets + '</b><span>(' + s.overs + ' ov)</span>'
        : s.firstInnings
          ? '<b>' +
            s.firstInnings.runs +
            '/' +
            s.firstInnings.wickets +
            '</b><span>(' +
            s.firstInnings.overs +
            ' ov)</span>'
          : s.target
            ? '<b>' + (s.target - 1) + '</b><span>1st innings</span>'
            : '<span class="waiting">Yet to bat</span>'
      return (
        '<div class="team ' +
        (current ? '' : 'dim') +
        '"><svg aria-hidden="true" width="38" height="40" viewBox="0 0 40 40">' +
        badges[index] +
        '</svg><strong>' +
        name +
        '</strong><div class="team-score">' +
        score +
        '</div></div>'
      )
    })
    .join('')
  const remain = oversPerInnings * 6 - s.legalBalls,
    need = s.target - s.runs
  let headline = teams[0].name + ' batting first'
  if (s.target) headline = teams[1].name + ' need ' + need + ' from ' + remain + ' balls'
  if (b.finished)
    headline = s.target
      ? need <= 0
        ? 'Jaipur Suns win'
        : need === 1
          ? 'Match tied'
          : 'Mumbai Kites win by ' + (need - 1) + ' runs'
      : 'Innings break · Jaipur need ' + (s.runs + 1) + ' to win'
  $('#chase').textContent = headline + (s.freeHit && !b.finished ? ' · Free hit' : '')
  const within = balls.filter((x) => x.over === b.over)
  $('#over').innerHTML =
    within.map((x) => dot(x.outcome)).join('') +
    '<span class="dot unplayed"></span>'.repeat(6 - within.filter((x) => x.legal).length)
  $('#sum').textContent = b.overRuns + (b.overRuns === 1 ? ' run' : ' runs')
  $('#rates').innerHTML =
    '<span>CRR <b>' +
    s.runRate.toFixed(2) +
    '</b></span>' +
    (s.target && !b.finished
      ? '<span>RRR <b>' + ((6 * need) / remain).toFixed(2) + '</b></span>'
      : '')
}
export function feed(balls, filter) {
  const shown = balls
    .filter((b) => filter === 'all' || (filter === 'big' ? b.batRuns >= 4 : b.wicket))
    .reverse()
  $('#commentary').innerHTML =
    shown
      .map((b) => {
        const divider =
          (b.overDone || b.finished) && filter === 'all'
            ? '<div class="over-end">End of over ' +
              b.over +
              ' &nbsp; · &nbsp; ' +
              b.overRuns +
              ' runs &nbsp; · &nbsp; ' +
              b.score.runs +
              '/' +
              b.score.wickets +
              '</div>'
            : ''
        return (
          divider +
          '<div class="ballrow"><time>' +
          (b.over - 1) +
          '.' +
          b.ball +
          '</time>' +
          dot(b.outcome) +
          '<div><small>' +
          b.bowler +
          ' to ' +
          b.batter +
          (b.source === 'model' ? icon('star') : '') +
          '</small><p>' +
          escapeText(b.commentary) +
          '</p></div><strong>' +
          b.score.runs +
          '/' +
          b.score.wickets +
          '</strong></div>'
        )
      })
      .join('') ||
    '<p class="empty">No ' +
      (filter === 'out' ? 'wickets' : 'boundaries') +
      ' yet this innings.</p>'
}
function table(el, headers, rows) {
  const t = document.createElement('table')
  for (const row of [headers, ...rows]) {
    const tr = t.insertRow()
    for (const item of row) {
      const cell = document.createElement(row === headers ? 'th' : 'td')
      cell.textContent = item
      tr.append(cell)
    }
  }
  el.replaceChildren(t)
}
export function scorecard({ balls, teams }) {
  const b = balls.at(-1),
    s = b.score
  const map = new Map()
  for (const x of balls) {
    const a = map.get(x.batter) ?? { r: 0, b: 0, f: 0, s: 0 }
    a.r += x.batRuns
    if (x.outcome !== 'Wd') a.b++
    if (x.batRuns === 4) a.f++
    if (x.batRuns === 6) a.s++
    a.out = x.wicket
    map.set(x.batter, a)
  }
  const batters = teams[b.innings - 1].players
  if (!b.finished)
    for (const i of [s.striker, s.other])
      if (!map.has(batters[i])) map.set(batters[i], { r: 0, b: 0, f: 0, s: 0 })
  table(
    $('#card'),
    ['Batter', 'R', 'B', '4s', '6s', 'SR'],
    Array.from(map, ([name, a]) => [
      name + (a.out ? ' · out' : !b.finished && batters[s.striker] === name ? ' *' : ''),
      a.r,
      a.b,
      a.f,
      a.s,
      a.b ? ((100 * a.r) / a.b).toFixed(1) : '–',
    ]),
  )
  const p = document.createElement('p')
  p.textContent =
    'Extras ' +
    balls.reduce((n, x) => n + x.extras, 0) +
    ' · Total ' +
    s.runs +
    '/' +
    s.wickets +
    ' in ' +
    s.overs +
    ' overs'
  $('#card').append(p)
}
export function renderRank(rows) {
  if (rows.length)
    table(
      $('#rows'),
      ['Fan', 'Overs', 'Exact', 'Points'],
      rows.map((x, i) => [i + 1 + '. ' + x.name, x.played, x.exact, x.points]),
    )
  else $('#rows').textContent = 'No picks yet. Be the first to play.'
}
export function line(el, title, body) {
  const p = document.createElement('p'),
    b = document.createElement('b')
  b.textContent = title
  p.append(b, document.createTextNode(body))
  el.append(p)
  el.scrollTop = el.scrollHeight
}

// Keep the buttons in place so a new ball never steals keyboard focus.
let chartInnings
let pinnedOver
export function runChart(game) {
  const { balls, teams, oversPerInnings } = game
  const last = balls.at(-1)
  const innings = last.fixture + '-' + last.innings
  if (chartInnings !== innings) {
    pinnedOver = null
    chartInnings = innings
    $('#chartTeam').textContent = teams[last.innings - 1].name
  }
  const columns = Array.from({ length: oversPerInnings }, () => [])
  for (const ball of balls) columns[ball.over - 1].push(ball)
  const peak = Math.max(12, ...columns.map((over) => over.at(-1)?.overRuns ?? 0))
  const bars = $('#bars')
  if (bars.childElementCount !== oversPerInnings) {
    bars.replaceChildren()
    for (let n = 1; n <= oversPerInnings; n++) {
      const bar = document.createElement('button')
      bar.innerHTML =
        '<strong></strong><span class="spoken"></span><span class="wicketMarks" aria-hidden="true"></span><span class="column"></span><span>' +
        n +
        '</span>'
      bars.append(bar)
    }
  }
  const selected = pinnedOver ?? last.over
  $('#follow').disabled = pinnedOver === null
  $('#follow').onclick = () => {
    pinnedOver = null
    runChart(game)
    bars.children[last.over - 1].focus()
  }
  columns.forEach((over, i) => {
    const bar = bars.children[i]
    const runs = over.at(-1)?.overRuns
    const wickets = over.filter((ball) => ball.wicket).length
    bar.disabled = !over.length
    bar.ariaPressed = String(i + 1 === selected)
    bar.querySelector('.spoken').textContent = bar.disabled
      ? 'Yet to bowl, over '
      : ' runs, ' + wickets + ' wickets in over '
    bar.firstElementChild.textContent = runs ?? ''
    const column = bar.querySelector('.column')
    column.style.height = ((runs ?? 0) / peak) * 70 + '%'
    bar.querySelector('.wicketMarks').textContent = '●'.repeat(wickets)
    bar.onclick = () => {
      pinnedOver = i + 1
      runChart(game)
    }
  })
  const over = columns[selected - 1]
  const end = over.at(-1)
  const wickets = over.filter((ball) => ball.wicket).length
  $('#selectedOver').textContent = 'Over ' + selected + ' · ' + end.bowler
  $('#sequence').innerHTML = over.map((ball) => dot(ball.outcome)).join('')
  $('#tally').textContent =
    end.overRuns +
    (end.overRuns === 1 ? ' run' : ' runs') +
    ' · ' +
    wickets +
    (wickets === 1 ? ' wicket' : ' wickets') +
    ' · ' +
    end.score.runs +
    '/' +
    end.score.wickets +
    ' after ' +
    end.score.overs +
    ' ov'
}
