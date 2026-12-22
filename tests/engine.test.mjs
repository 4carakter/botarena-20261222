// Engine tests: node tests/engine.test.mjs
import assert from 'node:assert';
import { playDuel, ordersForSeed, validBid, roundRobin, compareVersions } from '../game/src/engine.js';
import { BOTS, botById } from '../game/src/bots.js';

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('ok -', name); };

check('30 orders, size 1..5, ceiling 8..28', () => {
  const orders = ordersForSeed(42);
  assert.equal(orders.length, 30);
  for (const o of orders) {
    assert.ok(o.size >= 1 && o.size <= 5);
    assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
  }
});

check('same seed + bots = identical log and hash', () => {
  const a = playDuel(botById('taktik-v1'), botById('zufall-fix'), 99);
  const b = playDuel(botById('taktik-v1'), botById('zufall-fix'), 99);
  assert.equal(a.hash, b.hash);
  assert.deepEqual(a.total, b.total);
  const c = playDuel(botById('taktik-v1'), botById('zufall-fix'), 100);
  assert.notEqual(a.hash, c.hash);
});

check('bid validity: above cost, at/below ceiling, capacity', () => {
  const order = { size: 2, ceiling: 20 }; // cost 6
  assert.equal(validBid(6, order, 24), false);
  assert.equal(validBid(7, order, 24), true);
  assert.equal(validBid(20, order, 24), true);
  assert.equal(validBid(21, order, 24), false);
  assert.equal(validBid(10, order, 1), false);
  assert.equal(validBid(null, order, 24), false);
  assert.equal(validBid(10.5, order, 24), false);
});

check('tie goes to seat 1, seats swap in leg 2', () => {
  const flat = (id) => ({ id, name: id, bid: (s) => (s.capacityLeft >= s.size && s.ceiling > s.cost ? s.cost + 1 : null) });
  const log = playDuel(flat('x'), flat('y'), 7);
  for (const leg of log.legs) {
    for (const r of leg.rows) {
      if (r.valid[0] && r.valid[1] && r.bids[0] === r.bids[1]) assert.equal(r.winner, 0);
    }
  }
});

check('capacity never negative, profit = bid - cost', () => {
  for (const seed of [1, 7, 42, 2026]) {
    const log = playDuel(botById('sprint'), botById('marge'), seed);
    for (const leg of log.legs) {
      for (const r of leg.rows) {
        assert.ok(r.capacityAfter[0] >= 0 && r.capacityAfter[1] >= 0);
        if (r.winner >= 0) assert.equal(r.profit, r.bids[r.winner] - r.cost);
        else assert.equal(r.profit, 0);
      }
    }
    assert.equal(log.total[0], log.legs[0].score[0] + log.legs[1].score[1]);
    assert.equal(log.total[1], log.legs[0].score[1] + log.legs[1].score[0]);
  }
});

check('round-robin points: 3 win, 1 draw', () => {
  const { rows, matches } = roundRobin(BOTS, [7, 42]);
  assert.equal(matches.length, 30); // 15 pairs x 2 seeds
  for (const r of rows) {
    assert.equal(r.played, 10);
    assert.equal(r.points, r.wins * 3 + r.draws);
    assert.equal(r.wins + r.draws + r.losses, r.played);
  }
});

check('version comparison totals and changed orders', () => {
  const cmp = compareVersions(botById('taktik-v1'), botById('taktik-v2'),
    [botById('sprint'), botById('marge'), botById('sabar')], [7, 42, 99]);
  assert.equal(cmp.perOpponent.length, 3);
  assert.equal(cmp.diff, cmp.totalY - cmp.totalX);
  for (const c of cmp.changedOrders) assert.notEqual(c.xResult, c.yResult);
});

console.log(`\n${passed} tests passed`);
