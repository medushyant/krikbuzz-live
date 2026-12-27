import {
  $,
  all,
  icon,
  controls,
  scoreboard,
  runChart,
  feed,
  scorecard,
  renderRank,
  line,
} from './view.js'
controls()
const base = '/api/matches/demo/'
let game,
  user,
  picks = [],
  connected = false,
  filter = 'all',
  paused = false,
  signup = false,
  socket,
  retry,
  delay = 500,
  alerts = false
let token = sessionStorage.getItem('token')
const latest = () => game?.balls.at(-1)
const buttons = all('[data-bucket]')
async function api(url, body) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  })
  if (res.status === 401 && token) session(null)
  const json = await res.json().catch(() => {
    throw Error('The match service is unavailable. Try again in a moment.')
  })
  if (!res.ok) throw Error(json.error || 'Request failed. Try again.')
  return json
}
function notice(message = '') {
  $('#notice').textContent = message
  $('#notice').hidden = !message
}
function status(online) {
  connected = online
  $('#connection').classList.toggle('online', online)
  $('#connection').textContent = online
    ? 'Connected'
    : navigator.onLine
      ? 'Reconnecting…'
      : 'Offline'
  $('#live').textContent = online ? 'LIVE' : 'SAVED'
  $('#live').classList.toggle('offline', !online)
  renderPicks()
}
function renderPicks() {
  const window = latest()?.nextPrediction
  const chosen =
    window &&
    picks.find(
      (p) => p.fixture === window.fixture && p.over === window.over && p.innings === window.innings,
    )
  $('#prompt').textContent = window
    ? 'How many runs in over ' + window.over + '?'
    : 'New picks open with the next innings.'
  for (const b of buttons) {
    b.disabled = !connected || !window || !!chosen
    b.classList.toggle('selected', chosen?.bucket === b.dataset.bucket)
  }
  $('#picked').textContent = chosen ? 'Pick saved for over ' + window.over + '.' : ''
  const me = game?.leaderboard.find((x) => x.id === user?.id)
  $('#points').textContent = me
    ? me.points + ' pts · ' + me.exact + ' exact'
    : '10 pts for a correct pick'
}
function renderSummary() {
  const summary = game.summary
  $('.summary').hidden = !summary
  if (!summary) return
  $('.summary h2').textContent =
    game.teams[summary.innings - 1].code + ' · Demo ' + summary.fixture + ' highlights'
  $('#recap').replaceChildren()
  for (const text of summary.highlights) line($('#recap'), '', text)
}
function renderChat() {
  $('#messages').replaceChildren()
  if (!game.messages.length)
    line($('#messages'), 'Fan chat', 'No messages yet. Start the conversation.')
  for (const message of game.messages) line($('#messages'), message.name, message.text)
}
function draw() {
  $('#teams').dataset.seq = latest().seq
  scoreboard(game)
  scorecard(game)
  runChart(game)
  if (!paused) feed(game.balls, filter)
  renderPicks()
  const { balls, teams, oversPerInnings, summary } = game
  try {
    localStorage.setItem(
      'scorecard',
      JSON.stringify({ balls, teams, oversPerInnings, summary, messages: [], leaderboard: [] }),
    )
  } catch {}
}
function session(data) {
  token = data?.token
  user = data?.user
  picks = data?.picks ?? []
  if (token) sessionStorage.setItem('token', token)
  else sessionStorage.removeItem('token')
  $('#account').textContent = user ? user.name : 'Sign in'
  $('#fan-name').textContent = user?.name ?? ''
  $('#fan-email').textContent = user?.email ?? ''
  renderPicks()
}
async function refreshUser() {
  if (!token) return
  const before = token
  try {
    const data = await api('/api/me')
    if (token === before) session({ token, ...data })
  } catch {}
}
$('#account').onclick = () => $(user ? '#profile' : '#login').showModal()
$('#toggle').onclick = () => {
  signup = !signup
  $('#name-label').hidden = !signup
  $('#name').required = signup
  $('#password').autocomplete = signup ? 'new-password' : 'current-password'
  $('#auth-title').textContent = $('#submit-auth').textContent = signup
    ? 'Create account'
    : 'Sign in'
  $('#toggle').textContent = signup ? 'Sign in instead' : 'Create an account'
  $('#auth-error').textContent = ''
}
$('#try').onclick = async () => {
  const id = crypto.randomUUID()
  $('#try').disabled = true
  try {
    session(
      await api('/api/auth/signup', {
        email: id + '@fans.invalid',
        password: crypto.randomUUID(),
        name: 'Fan ' + id.slice(0, 6),
      }),
    )
    $('#login').close()
    $('#auth-error').textContent = ''
  } catch (err) {
    $('#auth-error').textContent = err.message
  } finally {
    $('#try').disabled = false
  }
}
$('#auth').onsubmit = async (e) => {
  e.preventDefault()
  $('#submit-auth').disabled = true
  try {
    const result = await api('/api/auth/' + (signup ? 'signup' : 'login'), {
      email: $('#email').value,
      password: $('#password').value,
      name: $('#name').value,
    })
    session(result)
    $('#login').close()
    $('#auth').reset()
    $('#auth-error').textContent = ''
    refreshUser()
  } catch (err) {
    $('#auth-error').textContent = err.message
  } finally {
    $('#submit-auth').disabled = false
  }
}
$('#logout').onclick = async () => {
  try {
    await api('/api/logout', {})
  } catch {
    notice('Signed out here. The server could not confirm session removal.')
  }
  session(null)
  $('#profile').close()
}
for (const btn of buttons)
  btn.onclick = async () => {
    if (!user) return $('#login').showModal()
    const window = latest().nextPrediction
    if (!window) return
    for (const b of buttons) b.disabled = true
    try {
      const { prediction } = await api(base + 'predictions', {
        ...window,
        bucket: btn.dataset.bucket,
      })
      picks.unshift(prediction)
      renderPicks()
    } catch (err) {
      renderPicks()
      $('#picked').textContent = err.message
    }
  }
for (const b of all('[data-filter]'))
  b.onclick = () => {
    filter = b.dataset.filter
    for (const btn of all('[data-filter]')) btn.setAttribute('aria-pressed', String(btn === b))
    if (game) feed(game.balls, filter)
    $('#commentary').scrollTop = 0
  }
$('#pause').onclick = () => {
  paused = !paused
  $('#pause').innerHTML = paused ? icon('play') + 'Resume' : icon('pause') + 'Pause'
  if (!paused && game) feed(game.balls, filter)
}
$('#post').onsubmit = async (e) => {
  e.preventDefault()
  if (!user) return $('#login').showModal()
  $('#post .send').disabled = true
  try {
    await api(base + 'chat', { text: $('#message').value })
    $('#message').value = ''
    $('#chat-note').textContent = ''
  } catch (err) {
    $('#chat-note').textContent = err.message
  } finally {
    $('#post .send').disabled = false
  }
}
$('#question').onsubmit = async (e) => {
  e.preventDefault()
  const question = $('#query').value.trim()
  if (!question || $('#question .send').disabled) return
  $('#question .send').disabled = true
  $('#query').value = ''
  $('#ask-intro').textContent = 'Checking the scorecard…'
  try {
    const { answer, seq } = await api(base + 'ask', { question })
    line($('#answers'), question, answer + ' · Ball #' + seq)
  } catch (err) {
    line($('#answers'), question, err.message)
  } finally {
    $('#ask-intro').textContent = 'Answers use the current innings.'
    $('#question .send').disabled = false
  }
}
for (const b of all('.suggestions button'))
  b.onclick = () => {
    $('#query').value = b.textContent
    $('#question').requestSubmit()
  }
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
if (Speech) {
  $('#voice').hidden = false
  $('#voice').onclick = () => {
    const recognition = new Speech()
    recognition.lang = 'en-IN'
    recognition.onresult = (e) => {
      $('#query').value = e.results[0][0].transcript
      $('#question').requestSubmit()
    }
    recognition.onerror = () => {
      $('#ask-intro').textContent = 'Voice input unavailable. Type a question below.'
    }
    recognition.onend = () => $('#voice').classList.remove('enabled')
    $('#voice').classList.add('enabled')
    recognition.start()
  }
}
const bell = $('#alerts')
bell.setAttribute('aria-pressed', 'false')
bell.onclick = async () => {
  bell.disabled = true
  let systemAlerts = false
  if (!alerts && 'Notification' in window && 'serviceWorker' in navigator) {
    try {
      systemAlerts = (await Notification.requestPermission()) === 'granted'
    } catch {
      // Some private browsers expose the API but reject permission requests.
    }
  }
  alerts = !alerts
  bell.disabled = false
  bell.classList.toggle('enabled', alerts)
  bell.setAttribute('aria-pressed', String(alerts))
  if (!alerts) return notice('Wicket alerts are off.')
  notice(
    systemAlerts
      ? 'Wicket alerts are on while this page is open.'
      : 'Wickets will appear here while the match is open.',
  )
}
async function wicketAlert(ball) {
  try {
    if (window.Notification?.permission === 'granted') {
      const worker = await navigator.serviceWorker?.getRegistration()
      if (worker?.active && alerts) {
        await worker.showNotification('Wicket!', { body: ball.commentary, icon: '/icon.svg' })
        return
      }
    }
  } catch {
    // A grant can expire or be denied by the OS before delivery.
  }
  if (alerts && connected) notice('Wicket! ' + ball.commentary)
}
function receive(event) {
  if (event.type === 'ball') {
    const prev = latest()
    if (event.seq <= prev.seq) return
    if (event.seq !== prev.seq + 1) return socket.close()
    if (event.innings !== prev.innings || event.fixture !== prev.fixture) game.balls = []
    game.balls.push(event)
    if (event.wicket && alerts && Date.now() - event.ts < 3000) void wicketAlert(event)
    draw()
  } else if (event.type === 'commentary') {
    const ball = game.balls.find((b) => b.seq === event.seq)
    if (ball) {
      ball.commentary = event.commentary
      ball.source = event.source
      if (!paused) feed(game.balls, filter)
    }
  } else if (event.type === 'leaderboard') {
    game.leaderboard = event.leaderboard
    renderRank(game.leaderboard)
    renderPicks()
  } else if (event.type === 'chat') {
    if (!game.messages.some((m) => m.id === event.id)) {
      game.messages.push(event)
      game.messages = game.messages.slice(-50)
      renderChat()
    }
  } else if (event.type === 'summary') {
    game.summary = event
    renderSummary()
  }
}
function reconnect() {
  status(false)
  clearTimeout(retry)
  retry = setTimeout(() => (game ? connect() : start()), delay + Math.random() * 300)
  delay = Math.min(10000, delay * 2)
}
function connect() {
  clearTimeout(retry)
  const ws = new WebSocket(
    (location.protocol === 'https:' ? 'wss://' : 'ws://') +
      location.host +
      '/ws?matchId=demo&since=' +
      latest().seq,
  )
  socket = ws
  ws.onmessage = (e) => {
    if (socket === ws) receive(JSON.parse(e.data))
  }
  ws.onopen = async () => {
    delay = 500
    if (socket !== ws) return ws.close()
    status(true)
    notice()
    refreshUser()
    // Capture chat and standings missed while offline, without replacing the ball cursor.
    try {
      const recent = await api(base + 'snapshot')
      if (socket !== ws) return
      game.messages = [
        ...recent.messages,
        ...game.messages.filter((m) => m.id > (recent.messages.at(-1)?.id ?? 0)),
      ].slice(-50)
      if (recent.balls.at(-1).seq >= latest().seq) game.leaderboard = recent.leaderboard
      game.summary = recent.summary
      game.ai = recent.ai
      $('#mode').textContent = game.ai ? '· AI assisted' : '· Scorebook mode'
      renderChat()
      renderRank(game.leaderboard)
      renderSummary()
      renderPicks()
    } catch {}
  }
  ws.onclose = async (e) => {
    if (socket !== ws) return
    if (e.code === 1006 && navigator.onLine) {
      try {
        const info = await api('/api/matches')
        if (info.matches[0].seq < latest().seq) return start()
      } catch {}
    }
    reconnect()
  }
}
async function start() {
  try {
    game = await api(base + 'snapshot')
    draw()
    renderChat()
    renderSummary()
    renderRank(game.leaderboard)
    connect()
  } catch {
    const saved = localStorage.getItem('scorecard')
    if (saved) {
      game = JSON.parse(saved)
      draw()
      notice('Showing your last saved scorecard. Reconnecting…')
    } else notice('Could not load the match. Retrying automatically…')
    reconnect()
  }
}
window.addEventListener('offline', () => {
  socket?.close()
  status(false)
  notice('Offline. The last saved scorecard is available.')
})
window.addEventListener('online', () => {
  clearTimeout(retry)
  if (game) connect()
  else start()
})
if ('serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(() => notice('Offline access is unavailable.'))
renderPicks()
start()
