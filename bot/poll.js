// This public URL accepts only anonymous ballots and serves aggregate totals.
const endpoint = 'https://script.google.com/macros/s/AKfycbxdOMS2GLpiTmxM2VmN67AZ3gKZFi4-wFg_VIDUVMg6MBHY4MSmBYc1I_aiU53rMj3HiQ/exec';
const buttons = [...document.querySelectorAll('.choices button')];
const statusLine = document.getElementById('status');
const retry = document.getElementById('retry');
const key = 'alexa-bot-vote-v1';
let choice = savedChoice(), pending = null, ticket = '', issued = 0;
const pendingKey = key + '-pending';
function rememberPending() {
  try {
    if (!pending) sessionStorage.removeItem(pendingKey);
    else sessionStorage.setItem(pendingKey, JSON.stringify({pending,ticket,issued}));
  } catch { /* Retry in memory when storage is blocked. */ }
}
function restorePending() {
  if (choice) return;
  try {
    const item = JSON.parse(sessionStorage.getItem(pendingKey));
    if (item && ['human','bot'].includes(item.pending) && /^[0-9a-f-]{36}$/i.test(item.ticket)
        && Date.now() - item.issued < 300000) {
      pending = item.pending;
      issued = item.issued;
      ticket = item.ticket;
      return;
    }
  } catch { /* Storage is optional. */ }
  rememberPending();
}
let highestTotal = -1, busy = false, refreshAt = 0, uncertain = false;

function savedChoice() {
  try {
    const value = localStorage.getItem(key);
    if (value === 'human' || value === 'bot') return value;
  } catch { /* Storage is optional. */ }
  return '';
}
function lockButtons() {
  for (const b of buttons) {
    b.disabled = busy || !!choice || !!pending || !ticket;
    b.setAttribute('aria-pressed', String(choice === b.value));
  }
}
function confirmVote(value) {
  choice = value;
  pending = null;
  rememberPending();
  ticket = '';
  retry.hidden = true;
  statusLine.textContent = 'You voted ' + choice.toUpperCase();
  lockButtons();
}
// History is optional. A malformed/missing chart must never block voting.
function drawTrend(history, current, now) {
  const figure = document.querySelector('#trend');
  const plot = document.querySelector('#plot');
  const svg = plot.querySelector('svg');
  const dates = figure.querySelector('.dates');
  const points = [];
  if (Array.isArray(history)) {
    for (const pair of history.slice(-288)) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [t,p] = pair;
      if (!Number.isSafeInteger(t) || t < 1 || t > now || !Number.isInteger(p) || p < 0 || p > 1000) continue;
      if (points.length && t <= points.at(-1)[0]) continue;
      points.push([t,p]);
    }
  }
  // The latest point is the tally actually received by this browser.
  const last = points.at(-1);
  if (!last || (last[0] < now && (now-last[0] >= 60 || last[1] !== current))) points.push([now,current]);
  else last[1] = current;

  const first = points[0][0], end = points.at(-1)[0];
  const zone = {timeZone:'America/New_York'};
  const day = new Intl.DateTimeFormat('en-US',{...zone,month:'short',day:'numeric'});
  const clock = new Intl.DateTimeFormat('en-US',{...zone,hour:'numeric',minute:'2-digit'});
  const sameDay = day.format(first*1000) === day.format(end*1000);
  const label = t => (sameDay ? '' : day.format(t*1000)+' ') + clock.format(t*1000);
  const detail = new Intl.DateTimeFormat('en-US',{...zone,hour:'numeric',minute:'2-digit',second:'2-digit'});
  const time = t => day.format(t*1000)+', '+detail.format(t*1000)+' ET';
  const pct = p => p/10+'%';
  const max = points.length-1;
  const text = (el, value) => {
    const span = document.createElement('span');
    span.textContent = value;
    el.append(span);
  };
  figure.hidden = false;
  const width = plot.clientWidth, height = plot.clientHeight;
  const x = t => max ? 6+(width-12)*(t-first)/(end-first) : width/2;
  const y = p => 8+(height-16)*(1-p/1000);
  svg.replaceChildren();
  function add(name, cls, attrs) {
    const el = document.createElementNS('http://www.w3.org/2000/svg',name);
    el.setAttribute('class',cls);
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
    svg.append(el);
    return el;
  }
  for (const p of [0,250,500,750,1000]) add('line',p===500?'track mid':'track',{x1:0,x2:width,y1:y(p),y2:y(p)});
  if (max) {
    for (const kind of ['human','bot']) {
      const coords = points.map(([t,p]) => x(t)+','+y(kind==='bot'?1000-p:p));
      add('polyline','trace '+kind,{points:coords.join(' ')});
    }
  }
  const guide = add('line','guide',{y1:4,y2:height-4});
  const human = add('circle','marker human',{r:5});
  const bot = add('circle','marker bot',{r:5});
  const keys = figure.querySelectorAll('.key span');
  let index = max;
  plot.setAttribute('role', max ? 'slider':'img');
  if (max) {
    plot.tabIndex = 0;
    plot.setAttribute('aria-valuemin','0');
    plot.setAttribute('aria-valuemax',max);
  } else {
    for (const attr of ['tabindex','aria-valuemin','aria-valuemax','aria-valuenow','aria-valuetext']) plot.removeAttribute(attr);
  }
  function select(i, inspect) {
    index = i;
    const [t,p] = points[i];
    const tie = p === 500;
    guide.style.display = inspect ? '' : 'none';
    guide.setAttribute('x1',x(t)); guide.setAttribute('x2',x(t));
    human.setAttribute('cx',x(t)); human.setAttribute('cy',y(p));
    human.setAttribute('r',tie?7:5);
    bot.setAttribute('cx',x(t)); bot.setAttribute('cy',y(1000-p));
    bot.setAttribute('r',tie?3.5:5);
    keys[0].parentElement.toggleAttribute('data-inspect',inspect);
    keys[0].textContent = 'Human'+(inspect?' '+pct(p):'');
    keys[1].textContent = 'Bot'+(inspect?' '+pct(1000-p):'');
    const reading = time(t)+', Human '+pct(p)+', Bot '+pct(1000-p);
    dates.replaceChildren();
    if (inspect || !max) text(dates,time(t));
    else if (label(first)===label(end)) text(dates,detail.format(first*1000)+' – '+detail.format(end*1000)+' ET');
    else {
      text(dates,label(first));
      text(dates,label(end)+' ET');
    }
    if (max) {
      plot.setAttribute('aria-label','Vote share over time');
      plot.setAttribute('aria-valuenow',i);
      plot.setAttribute('aria-valuetext',reading);
    } else plot.setAttribute('aria-label',reading);
  }
  function pointer(e) {
    if (!max) return;
    const offset = e.clientX-plot.getBoundingClientRect().left;
    let best = 0;
    for (let j=1; j<=max; j++) {
      if (Math.abs(x(points[j][0])-offset)<Math.abs(x(points[best][0])-offset)) best=j;
    }
    select(best,true);
  }
  plot.onpointerdown = pointer;
  plot.onpointermove = pointer;
  plot.onpointerleave = e => { if (e.pointerType==='mouse' && !plot.matches(':focus-visible')) select(max,false); };
  plot.onblur = () => select(max,false);
  plot.onfocus = () => { if (max && plot.matches(':focus-visible')) select(index,true); };
  plot.onkeydown = e => {
    if (!max) return;
    const next = {Home:0,End:max,ArrowLeft:index-1,ArrowDown:index-1,ArrowRight:index+1,ArrowUp:index+1}[e.key];
    if (e.key==='Escape') select(max,false);
    if (!Number.isInteger(next)) return;
    e.preventDefault();
    select(Math.min(max,Math.max(0,next)),true);
  };
  select(max,false);
}

let chartState = null;
function renderTrend() {
  const figure = document.querySelector('#trend');
  if (!figure) return;
  if (!chartState) { figure.hidden = true; return; }
  try { drawTrend(...chartState); }
  catch { figure.hidden = true; }
}
window.addEventListener('resize',renderTrend);

function totals(data) {
  const {human,bot} = data;
  if (![human,bot,human+bot].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error();
  const total = human + bot;
  if (total < highestTotal) throw Error('Stale tally');
  highestTotal = total;
  const count = document.getElementById('total');
  if (count) {
    count.hidden = total <= 50;
    count.textContent = count.hidden ? '' : total.toLocaleString('en-US') + ' votes';
  }
  const pct = total ? Math.round(1000 * human / total) : 0;
  for (const b of buttons) {
    const result = b.querySelector('span');
    const percent = (b.value === 'human' ? pct : 1000 - pct) / 10;
    result.hidden = !total;
    result.textContent = total ? percent + '%' : '';
  }
  chartState = total ? [data.trend, pct, Math.floor(Date.now()/1000)] : null;
  renderTrend();
}
async function request(wantTicket, ballot) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const url = new URL(endpoint);
    if (wantTicket) url.searchParams.set('ballot','1');
    const response = await fetch(url, {
      method: ballot ? 'POST' : 'GET', body: ballot, signal: controller.signal,
      credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store'
    });
    if (!response.ok) throw Error();
    return await response.json();
  } finally { clearTimeout(timer); }
}
async function getCounts() {
  const now = Date.now();
  const data = await request(!choice);
  if (data.error) throw Error();
  totals(data);
  if (!choice) {
    if (!/^[a-f0-9-]{36}$/i.test(data.ticket)) throw Error();
    ticket = data.ticket;
    issued = now;
  }
  refreshAt = Date.now() + 30000;
}
function failure(message) {
  statusLine.textContent = message;
  retry.hidden = false;
}
async function refresh() {
  if (busy || pending) return;
  busy = true;
  retry.hidden = true;
  if (highestTotal < 0) statusLine.textContent = 'Loading votes…';
  try {
    await getCounts();
    const recorded = choice || savedChoice();
    if (recorded) confirmVote(recorded);
    else statusLine.textContent = 'Pick one to vote';
  } catch {
    failure(highestTotal < 0 ? 'Couldn’t load votes.' : 'Showing the last known tally.');
  } finally { busy = false; lockButtons(); }
}
async function cast(value) {
  if (busy || choice) return;
  const saved = savedChoice();
  if (saved) return confirmVote(saved);
  busy = true;
  retry.hidden = true;
  statusLine.textContent = 'Recording ' + value.toUpperCase() + '…';
  lockButtons();
  try {
    if (!pending) {
      if (!ticket || Date.now() - issued > 240000) await getCounts();
      pending = value;
      uncertain = false;
    }
    rememberPending();
    const ballot = pending + ':' + ticket;
    let data;
    try {
      data = await request(false, ballot);
    } catch {
      uncertain = true;
      statusLine.textContent = 'Checking your vote…';
      data = await request(false, ballot);
    }
    if (data.error === 'limit' || data.error === 'busy') {
      if (!uncertain) { pending = null; rememberPending(); }
      failure('Poll busy. Try again in a minute.');
      return;
    }
    if (data.error === 'expired') {
      if (uncertain) {
        statusLine.textContent = 'Vote unconfirmed. Reload to see the tally.';
        return;
      }
      pending = null;
      rememberPending();
      ticket = '';
      failure('Select Retry, then choose again.');
      return;
    }
    if (data.vote !== value || !data[value]) throw Error();
    totals(data);
    try { localStorage.setItem(key,value); } catch { /* The current page remains locked. */ }
    confirmVote(data.vote);
    refreshAt = Date.now() + 30000;
  } catch {
    uncertain = !!pending;
    failure(pending ? 'Vote unconfirmed. Select Retry.' : 'Couldn’t load the poll.');
  } finally {
    busy = false;
    lockButtons();
  }
}
for (const button of buttons) button.addEventListener('click', () => cast(button.value));
retry.addEventListener('click', () => pending ? cast(pending) : refresh());
window.addEventListener('storage', () => {
  const saved = savedChoice();
  if (saved && !busy) { confirmVote(saved); refresh(); }
});
window.addEventListener('pageshow', e => { if (e.persisted && !pending) refresh(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() >= refreshAt && retry.hidden) refresh();
});
restorePending();
if (pending) {
  uncertain = true;
  statusLine.textContent = 'Vote unconfirmed. Select Retry.';
  retry.hidden = false;
} else refresh();

// The poll must work even if the follower snapshot is missing or out of date.
const goal = document.querySelector('.goal');
const time = goal.querySelector('time');
const stamp = Date.parse(time?.dateTime);
const bar = goal.querySelector('progress');
if (!Number.isFinite(stamp) || !bar?.hasAttribute('value') || stamp > Date.now() + 300000) {
  goal.querySelector('.scale span').hidden = true;
  if (bar) bar.hidden = true;
  goal.querySelector('p').textContent = 'X follower count unavailable';
} else if (Date.now() - stamp > 86400000) {
  goal.querySelector('p').firstChild.textContent = 'Last X follower snapshot, ';
}
