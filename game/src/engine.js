// BotArena engine: sealed-bid delivery orders, fully deterministic.
// A duel is 30 orders played twice (seats swapped). Same seed + same bots
// always produce byte-identical logs; the log hash proves it.

export const ORDERS_PER_LEG = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;

// mulberry32: tiny seeded PRNG, stable across browsers and Node.
export function rngFromSeed(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(text) {
  // FNV-1a 32-bit, rendered as 8 hex chars.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// The 30 orders of a duel: size 1..5 capacity units, ceiling 8..28 points.
export function ordersForSeed(seed) {
  const rng = rngFromSeed(seed);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_LEG; i++) {
    orders.push({
      index: i,
      size: 1 + Math.floor(rng() * 5),
      ceiling: 8 + Math.floor(rng() * 21),
    });
  }
  return orders;
}

export function orderCost(order) {
  return order.size * COST_PER_UNIT;
}

// A bid counts only above cost, at or below the ceiling, with capacity left.
export function validBid(bid, order, capacityLeft) {
  return (
    Number.isInteger(bid) &&
    bid > orderCost(order) &&
    bid <= order.ceiling &&
    capacityLeft >= order.size
  );
}

function askBot(bot, state) {
  try {
    const bid = bot.bid(state);
    return bid === null || bid === undefined ? null : bid;
  } catch {
    return null; // a crashing bot passes; the duel never crashes with it
  }
}

// One leg: seat1 has tie priority. Bots see only their own visible state.
export function playLeg(botSeat1, botSeat2, orders, seed, legNumber) {
  const seats = [
    { bot: botSeat1, capacity: START_CAPACITY, score: 0, won: 0 },
    { bot: botSeat2, capacity: START_CAPACITY, score: 0, won: 0 },
  ];
  const rows = [];
  for (const order of orders) {
    const bids = seats.map((seat, i) =>
      askBot(seat.bot, {
        seed,
        leg: legNumber,
        seat: i + 1,
        orderIndex: order.index,
        ordersLeft: ORDERS_PER_LEG - order.index,
        size: order.size,
        ceiling: order.ceiling,
        cost: orderCost(order),
        capacityLeft: seat.capacity,
        myScore: seat.score,
        opponentScore: seats[1 - i].score,
        opponentCapacityLeft: seats[1 - i].capacity,
      }),
    );
    const ok = bids.map((bid, i) => validBid(bid, order, seats[i].capacity));
    let winner = -1;
    if (ok[0] && ok[1]) winner = bids[0] <= bids[1] ? 0 : 1; // tie: seat 1
    else if (ok[0]) winner = 0;
    else if (ok[1]) winner = 1;

    let profit = 0;
    if (winner >= 0) {
      profit = bids[winner] - orderCost(order);
      seats[winner].capacity -= order.size;
      seats[winner].score += profit;
      seats[winner].won += 1;
    }
    rows.push({
      leg: legNumber,
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: orderCost(order),
      bids: [bids[0], bids[1]],
      valid: ok,
      winner, // 0 = seat1, 1 = seat2, -1 = nobody
      profit,
      capacityAfter: [seats[0].capacity, seats[1].capacity],
      scoreAfter: [seats[0].score, seats[1].score],
      reason: explain(order, bids, ok, winner),
    });
  }
  return {
    rows,
    score: [seats[0].score, seats[1].score],
    won: [seats[0].won, seats[1].won],
    capacityLeft: [seats[0].capacity, seats[1].capacity],
  };
}

function explain(order, bids, ok, winner) {
  const label = (i) => (bids[i] === null ? 'passed' : `bid ${bids[i]}`);
  if (winner === -1) {
    if (order.ceiling <= orderCost(order))
      return `Ceiling ${order.ceiling} never beats cost ${orderCost(order)} — no valid bid exists.`;
    return `No valid bid (${label(0)} / ${label(1)}), order unfilled.`;
  }
  const loser = 1 - winner;
  if (!ok[loser])
    return `Seat ${winner + 1} wins unopposed: seat ${loser + 1} ${bids[loser] === null ? 'passed' : 'bid invalid'}.`;
  if (bids[0] === bids[1])
    return `Equal bids ${bids[0]} — seat priority gives it to seat 1.`;
  return `Seat ${winner + 1} undercuts ${bids[loser]} with ${bids[winner]}.`;
}

// Full duel: same orders twice, seats swapped in leg 2.
export function playDuel(botA, botB, seed) {
  const orders = ordersForSeed(seed);
  const leg1 = playLeg(botA, botB, orders, seed, 1);
  const leg2 = playLeg(botB, botA, orders, seed, 2);
  const totalA = leg1.score[0] + leg2.score[1];
  const totalB = leg1.score[1] + leg2.score[0];
  const log = {
    format: 'botarena-duel/v1',
    seed,
    botA: botA.id,
    botB: botB.id,
    orders,
    legs: [leg1, leg2],
    total: [totalA, totalB],
    winner: totalA === totalB ? 'draw' : totalA > totalB ? 'A' : 'B',
  };
  log.hash = hashString(JSON.stringify({ ...log, hash: undefined }));
  return log;
}

// Round-robin: every pair once as a full duel (both seat orders inside).
export function roundRobin(bots, seeds) {
  const table = new Map(
    bots.map((b) => [
      b.id,
      { id: b.id, name: b.name, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0 },
    ]),
  );
  const matches = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        const log = playDuel(bots[i], bots[j], seed);
        matches.push({ a: bots[i].id, b: bots[j].id, seed, total: log.total, winner: log.winner, hash: log.hash });
        const ra = table.get(bots[i].id);
        const rb = table.get(bots[j].id);
        ra.played++; rb.played++;
        ra.scoreSum += log.total[0];
        rb.scoreSum += log.total[1];
        if (log.winner === 'draw') { ra.draws++; rb.draws++; ra.points++; rb.points++; }
        else if (log.winner === 'A') { ra.wins++; rb.losses++; ra.points += 3; }
        else { rb.wins++; ra.losses++; rb.points += 3; }
      }
    }
  }
  const rows = [...table.values()]
    .map((r) => ({ ...r, avgScore: r.played ? r.scoreSum / r.played : 0 }))
    .sort((x, y) => y.points - x.points || y.avgScore - x.avgScore || x.name.localeCompare(y.name));
  return { rows, matches };
}

// Version comparison: X and Y face the same opponents on the same seeds.
// Returns per-opponent totals plus every order whose winner flipped.
export function compareVersions(botX, botY, opponents, seeds) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  for (const opp of opponents) {
    let sumX = 0;
    let sumY = 0;
    for (const seed of seeds) {
      const logX = playDuel(botX, opp, seed);
      const logY = playDuel(botY, opp, seed);
      sumX += logX.total[0];
      sumY += logY.total[0];
      for (let leg = 0; leg < 2; leg++) {
        for (let i = 0; i < ORDERS_PER_LEG; i++) {
          const rx = logX.legs[leg].rows[i];
          const ry = logY.legs[leg].rows[i];
          // Normalise winner to "version bot / opponent / nobody" per leg.
          const norm = (row, versionSeat) =>
            row.winner === -1 ? 'none' : row.winner === versionSeat ? 'version' : 'opponent';
          const versionSeat = leg === 0 ? 0 : 1;
          const wx = norm(rx, versionSeat);
          const wy = norm(ry, versionSeat);
          if (wx !== wy) {
            changedOrders.push({
              opponent: opp.name,
              seed,
              leg: leg + 1,
              index: i,
              size: rx.size,
              ceiling: rx.ceiling,
              xBid: rx.bids[versionSeat],
              yBid: ry.bids[versionSeat],
              xResult: wx,
              yResult: wy,
            });
          }
        }
      }
    }
    perOpponent.push({ opponent: opp.name, x: sumX, y: sumY, diff: sumY - sumX });
    totalX += sumX;
    totalY += sumY;
  }
  return { perOpponent, totalX, totalY, diff: totalY - totalX, changedOrders };
}
