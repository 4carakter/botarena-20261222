import { BOTS, botById } from './bots.js';
import { playDuel, roundRobin, compareVersions, hashString, START_CAPACITY } from './engine.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

// ---------- pickers ----------
function fillPicker(el, selected) {
  el.innerHTML = BOTS.map(
    (b) => `<option value="${b.id}"${b.id === selected ? ' selected' : ''}>${b.name}</option>`,
  ).join('');
}
fillPicker($('botA'), params.get('a') || 'taktik-v1');
fillPicker($('botB'), params.get('b') || 'marge');
fillPicker($('replayA'), params.get('a') || 'taktik-v1');
fillPicker($('replayB'), params.get('b') || 'marge');
fillPicker($('verX'), 'taktik-v1');
fillPicker($('verY'), 'taktik-v2');
if (params.get('seed')) {
  $('seed').value = params.get('seed');
  $('replaySeed').value = params.get('seed');
}

// ---------- tabs ----------
function showScreen(name) {
  document.querySelectorAll('#tabs button').forEach((b) =>
    b.classList.toggle('active', b.dataset.screen === name));
  document.querySelectorAll('.screen').forEach((s) =>
    s.classList.toggle('active', s.id === `screen-${name}`));
}
$('tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-screen]');
  if (btn) showScreen(btn.dataset.screen);
});

// ---------- duel view (shared by arena + replay) ----------
function flatRows(log) {
  return [...log.legs[0].rows, ...log.legs[1].rows];
}

// Score/capacity of bot A and B after `cursor` orders (0..60).
function stateAt(log, cursor) {
  const rows = flatRows(log);
  let a = { score: 0, capacity: START_CAPACITY, won: 0 };
  let b = { score: 0, capacity: START_CAPACITY, won: 0 };
  for (let i = 0; i < cursor; i++) {
    const r = rows[i];
    // leg 1 seats are [A,B]; leg 2 seats are [B,A]
    const seatOfA = r.leg === 1 ? 0 : 1;
    a = { score: r.scoreAfter[seatOfA], capacity: r.capacityAfter[seatOfA], won: a.won + (r.winner === seatOfA ? 1 : 0) };
    b = { score: r.scoreAfter[1 - seatOfA], capacity: r.capacityAfter[1 - seatOfA], won: b.won + (r.winner === 1 - seatOfA ? 1 : 0) };
    if (i === 29) { // leg boundary: capacity refills, score carries
      a.capacity = START_CAPACITY;
      b.capacity = START_CAPACITY;
    }
  }
  return { a, b };
}

function fighterCard(bot, st, side) {
  const pct = Math.round((st.capacity / START_CAPACITY) * 100);
  return `<div class="fighter">
    <h2><span class="dot" style="background:${bot.color}"></span>${bot.name} <span class="meta">(${side})</span></h2>
    <div class="blurb">${bot.blurb}</div>
    <div class="bigscore">${st.score}</div>
    <div class="meter"><i style="width:${pct}%;background:${bot.color}"></i></div>
    <div class="meta">capacity ${st.capacity} / ${START_CAPACITY} · orders won ${st.won}</div>
  </div>`;
}

function renderDuel(view) {
  const { log, cursor } = view;
  const botA = botById(log.botA);
  const botB = botById(log.botB);
  const st = stateAt(log, cursor);
  const leg = cursor <= 30 ? 1 : 2;
  const done = cursor >= 60;
  const verdict = done
    ? log.winner === 'draw'
      ? '🤝 Draw'
      : `🏆 ${log.winner === 'A' ? botA.name : botB.name} wins ${log.total[0]}–${log.total[1]}`
    : `Leg ${leg} of 2${leg === 2 ? ' · seats swapped' : ''}`;
  view.scoreEl.innerHTML =
    fighterCard(botA, st.a, 'A') +
    `<div class="centerbox"><div class="leg">${verdict}</div>
       <div>seed <b>${log.seed}</b></div><div>hash <code>${log.hash}</code></div></div>` +
    fighterCard(botB, st.b, 'B');

  // order grids, one per leg
  let html = '';
  log.legs.forEach((legData, li) => {
    html += `<div class="legtitle">Leg ${li + 1} — seat 1: ${li === 0 ? botA.name : botB.name} (tie priority)</div><div class="grid">`;
    legData.rows.forEach((r) => {
      const flat = li * 30 + r.index;
      const seen = flat < cursor;
      const winnerBot = r.winner === -1 ? null : (li === 0 ? [botA, botB] : [botB, botA])[r.winner];
      const cls = [
        'cell',
        seen ? '' : 'future',
        flat === cursor - 1 ? 'current' : '',
        seen && winnerBot === botA ? 'wonA' : seen && winnerBot === botB ? 'wonB' : '',
      ].join(' ');
      html += `<div class="${cls}" data-flat="${flat}">
        <div class="n">#${r.index + 1}</div><div class="sz">${r.size}▦</div>
        <div class="ceil">ceil ${r.ceiling} · cost ${r.cost}</div>
        <div class="win" style="color:${seen && winnerBot ? winnerBot.color : 'var(--muted)'}">${
          seen ? (winnerBot ? winnerBot.name : 'unfilled') : '·'
        }</div></div>`;
    });
    html += '</div>';
  });
  view.gridEl.innerHTML = html;
  view.gridEl.querySelectorAll('.cell').forEach((cell) =>
    cell.addEventListener('click', () => {
      view.cursor = Number(cell.dataset.flat) + 1;
      syncView(view);
    }));

  // detail of the last revealed order
  if (cursor === 0) {
    view.detailEl.innerHTML = `<h3>Ready</h3><p class="meta">Press play or step forward. Both bots bid blind on every order; the lowest valid bid wins and profits bid − cost.</p>`;
  } else {
    const r = flatRows(log)[cursor - 1];
    const seatBots = r.leg === 1 ? [botA, botB] : [botB, botA];
    const bidText = (i) =>
      r.bids[i] === null ? 'pass' : `${r.bids[i]}${r.valid[i] ? '' : ' (invalid)'}`;
    view.detailEl.innerHTML = `<h3>Leg ${r.leg} · Order #${r.index + 1}</h3>
      <div class="kv"><span>Size / ceiling / cost</span><b>${r.size} units · ${r.ceiling} · ${r.cost}</b></div>
      <div class="kv"><span>${seatBots[0].name} bid (seat 1)</span><b>${bidText(0)}</b></div>
      <div class="kv"><span>${seatBots[1].name} bid (seat 2)</span><b>${bidText(1)}</b></div>
      <div class="kv"><span>Winner</span><b>${r.winner === -1 ? 'nobody' : seatBots[r.winner].name}</b></div>
      <div class="kv"><span>Profit</span><b>${r.profit ? '+' + r.profit : '0'}</b></div>
      <div class="kv"><span>Score after (A–B)</span><b>${st.a.score} – ${st.b.score}</b></div>
      <div class="reason">💡 ${r.reason}</div>`;
  }
  view.scrubEl.value = cursor;
  view.labelEl.textContent = `order ${cursor} / 60`;
}

function syncView(view) {
  view.cursor = Math.max(0, Math.min(60, view.cursor));
  renderDuel(view);
}

// ---------- arena ----------
const arena = {
  log: null, cursor: 0, timer: null,
  scoreEl: $('scoreboard'), gridEl: $('orderGrid'), detailEl: $('orderDetail'),
  scrubEl: $('scrub'), labelEl: $('cursorLabel'),
};
function newDuel() {
  stopPlay();
  arena.log = playDuel(botById($('botA').value), botById($('botB').value), Number($('seed').value) || 0);
  arena.cursor = Number(params.get('step') || 0);
  $('seedEcho').textContent = arena.log.seed;
  $('logHash').textContent = arena.log.hash;
  syncView(arena);
}
function stopPlay() {
  if (arena.timer) clearInterval(arena.timer);
  arena.timer = null;
  $('playPause').textContent = '▶ Play';
}
$('newDuel').addEventListener('click', newDuel);
$('stepFwd').addEventListener('click', () => { stopPlay(); arena.cursor++; syncView(arena); });
$('stepBack').addEventListener('click', () => { stopPlay(); arena.cursor--; syncView(arena); });
$('scrub').addEventListener('input', (e) => { stopPlay(); arena.cursor = Number(e.target.value); syncView(arena); });
$('playPause').addEventListener('click', () => {
  if (arena.timer) return stopPlay();
  if (arena.cursor >= 60) arena.cursor = 0;
  $('playPause').textContent = '⏸ Pause';
  arena.timer = setInterval(() => {
    arena.cursor++;
    syncView(arena);
    if (arena.cursor >= 60) stopPlay();
  }, 650);
});

// ---------- replay ----------
const replay = {
  log: null, cursor: 0,
  scoreEl: $('replayScore'), gridEl: $('replayGrid'), detailEl: $('replayDetail'),
  scrubEl: $('replayScrub'), labelEl: $('replayCursorLabel'),
};
function openReplay() {
  replay.log = playDuel(botById($('replayA').value), botById($('replayB').value), Number($('replaySeed').value) || 0);
  replay.cursor = Number(params.get('step') || 0);
  $('replaySeedEcho').textContent = replay.log.seed;
  $('replayHash').textContent = replay.log.hash;
  syncView(replay);
}
$('openReplay').addEventListener('click', openReplay);
$('replayFwd').addEventListener('click', () => { replay.cursor++; syncView(replay); });
$('replayBack').addEventListener('click', () => { replay.cursor--; syncView(replay); });
$('replayScrub').addEventListener('input', (e) => { replay.cursor = Number(e.target.value); syncView(replay); });

// ---------- leaderboard ----------
function parseSeeds(text) {
  const seeds = text.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n));
  return seeds.length ? seeds : [42];
}
function runLeague() {
  const seeds = parseSeeds($('leagueSeeds').value);
  const { rows, matches } = roundRobin(BOTS, seeds);
  $('leagueTable').innerHTML = `<h3 style="margin-top:0">League table · ${matches.length} duels · seeds ${seeds.join(', ')}</h3>
    <table><tr><th>Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th><th>Points</th><th>Avg score</th></tr>
    ${rows.map((r, i) => `<tr class="${i === 0 ? 'top' : ''}"><td><span class="dot" style="background:${botById(r.id).color}"></span>${i === 0 ? '👑 ' : ''}${r.name}</td>
      <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td><b>${r.points}</b></td><td>${r.avgScore.toFixed(1)}</td></tr>`).join('')}
    </table>`;
  $('leagueMatches').innerHTML = `<h3 style="margin-top:0">Every duel</h3><div class="scroll"><table>
    <tr><th>Match</th><th>Seed</th><th>Score</th><th>Winner</th><th>Log hash</th></tr>
    ${matches.map((m) => `<tr><td>${botById(m.a).name} vs ${botById(m.b).name}</td><td>${m.seed}</td>
      <td>${m.total[0]}–${m.total[1]}</td><td>${m.winner === 'draw' ? 'draw' : botById(m.winner === 'A' ? m.a : m.b).name}</td>
      <td><code>${m.hash}</code></td></tr>`).join('')}
    </table></div>`;
}
$('runLeague').addEventListener('click', runLeague);

// ---------- version comparison ----------
function runCompare() {
  const x = botById($('verX').value);
  const y = botById($('verY').value);
  const opponents = BOTS.filter((b) => b.id !== x.id && b.id !== y.id).slice(0, 3);
  const seeds = parseSeeds($('compareSeeds').value);
  const cmp = compareVersions(x, y, opponents, seeds);
  const cls = cmp.diff > 0 ? 'pos' : cmp.diff < 0 ? 'neg' : '';
  $('compareSummary').innerHTML = `<h3 style="margin-top:0">${x.name} → ${y.name} · opponents ${opponents.map((o) => o.name).join(', ')} · seeds ${seeds.join(', ')}</h3>
    <table><tr><th>Opponent</th><th>${x.name} total</th><th>${y.name} total</th><th>Difference</th></tr>
    ${cmp.perOpponent.map((r) => `<tr><td>${r.opponent}</td><td>${r.x}</td><td>${r.y}</td>
      <td class="${r.diff > 0 ? 'pos' : r.diff < 0 ? 'neg' : ''}">${r.diff > 0 ? '+' : ''}${r.diff}</td></tr>`).join('')}
    <tr class="top"><td>All opponents</td><td>${cmp.totalX}</td><td>${cmp.totalY}</td>
      <td class="${cls}">${cmp.diff > 0 ? '+' : ''}${cmp.diff}</td></tr></table>
    <p class="meta">${cmp.changedOrders.length} orders changed winner between the two versions.</p>`;
  $('compareChanged').innerHTML = `<h3 style="margin-top:0">Orders where the result changed</h3><div class="scroll"><table>
    <tr><th>Opponent</th><th>Seed</th><th>Leg</th><th>Order</th><th>Size</th><th>Ceil</th><th>${x.name} bid → result</th><th>${y.name} bid → result</th></tr>
    ${cmp.changedOrders.slice(0, 80).map((c) => `<tr><td>${c.opponent}</td><td>${c.seed}</td><td>${c.leg}</td><td>#${c.index + 1}</td>
      <td>${c.size}</td><td>${c.ceiling}</td>
      <td>${c.xBid ?? 'pass'} → ${c.xResult}</td><td>${c.yBid ?? 'pass'} → ${c.yResult}</td></tr>`).join('')}
    </table></div>`;
}
$('runCompare').addEventListener('click', runCompare);

// ---------- developer ----------
$('interfaceCode').textContent = `const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  blurb: 'What it does, in one line.',
  bid(state) {
    // state: { seed, leg, seat, orderIndex, ordersLeft,
    //          size, ceiling, cost, capacityLeft,
    //          myScore, opponentScore, opponentCapacityLeft }
    if (state.capacityLeft < state.size) return null; // pass
    const room = state.ceiling - state.cost;
    if (room < 3) return null;
    return state.cost + Math.round(room * 0.4); // integer bid
  },
};`;
$('exportLog').addEventListener('click', () => {
  $('logJson').value = JSON.stringify(arena.log, null, 2);
  $('importStatus').textContent = `Exported duel seed ${arena.log.seed}, hash ${arena.log.hash}.`;
});
$('importLog').addEventListener('click', () => {
  try {
    const log = JSON.parse($('logJson').value);
    const recomputed = hashString(JSON.stringify({ ...log, hash: undefined }));
    const ok = recomputed === log.hash;
    $('importStatus').textContent = ok
      ? `✅ Hash verified (${log.hash}). ${botById(log.botA).name} vs ${botById(log.botB).name}, seed ${log.seed}, total ${log.total[0]}–${log.total[1]}.`
      : `⚠️ Hash mismatch: log says ${log.hash}, content hashes to ${recomputed}. Do not trust this log.`;
    if (ok) {
      replay.log = log;
      replay.cursor = 60;
      $('replaySeedEcho').textContent = log.seed;
      $('replayHash').textContent = log.hash;
      syncView(replay);
    }
  } catch (err) {
    $('importStatus').textContent = `⚠️ Not valid JSON: ${err.message}`;
  }
});

// ---------- boot (URL params drive screenshots) ----------
newDuel();
openReplay();
runLeague();
runCompare();
if (params.get('screen')) showScreen(params.get('screen'));
