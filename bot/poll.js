// This public URL accepts only anonymous ballots and serves aggregate totals.
const endpoint = 'https://script.google.com/macros/s/AKfycbxdOMS2GLpiTmxM2VmN67AZ3gKZFi4-wFg_VIDUVMg6MBHY4MSmBYc1I_aiU53rMj3HiQ/exec';
const buttons = [...document.querySelectorAll('.choices button')];
const totalLabel = document.getElementById('total');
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
function totals(data) {
  const {human,bot} = data;
  if (![human,bot,human+bot].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error();
  const total = human + bot;
  if (total < highestTotal) throw Error('Stale tally');
  highestTotal = total;
  const pct = total ? Math.round(1000 * human / total) : 0;
  for (const b of buttons) {
    const result = b.querySelector('span');
    const percent = (b.value === 'human' ? pct : 1000 - pct) / 10;
    result.hidden = !total;
    result.textContent = total ? percent + '%' : '';
  }
  totalLabel.textContent = total.toLocaleString('en-US') + (total === 1 ? ' vote' : ' votes');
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
  if (highestTotal < 0) totalLabel.textContent = '';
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
      failure('Ballot expired. Please refresh.');
      return;
    }
    if (data.vote !== value || !data[value]) throw Error();
    totals(data);
    try { localStorage.setItem(key,value); } catch { /* The current page remains locked. */ }
    confirmVote(data.vote);
    refreshAt = Date.now() + 30000;
  } catch {
    uncertain = !!pending;
    failure(pending ? 'Vote unconfirmed. Retry this ballot.' : 'Couldn’t load a ballot.');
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
  statusLine.textContent = 'Vote unconfirmed. Retry this ballot.';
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
