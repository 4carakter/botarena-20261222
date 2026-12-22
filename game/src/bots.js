// Built-in reference bots. A bot is { id, name, blurb, bid(state) } where
// bid returns an integer bid or null to pass. All deterministic: the only
// randomness is seeded from the duel seed, so replays never drift.

import { rngFromSeed } from './engine.js';

function clampBid(state, wanted) {
  if (state.capacityLeft < state.size) return null;
  const bid = Math.min(wanted, state.ceiling);
  return bid > state.cost ? bid : null;
}

// Sprint: bids cost+1, wins volume, thin profit per order.
const sprint = {
  id: 'sprint',
  name: 'Sprint',
  color: '#ffcf5c',
  blurb: 'Bids low (about 30% of the room) to win volume, skips fat low-ceiling orders early.',
  bid: (s) => {
    const room = s.ceiling - s.cost;
    if (room < 3) return null;
    if (s.size >= 4 && room < 6 && s.ordersLeft > 8) return null;
    return clampBid(s, s.cost + Math.max(2, Math.round(room * 0.3)));
  },
};

// Marge: keeps a fat margin, only plays when the ceiling leaves room.
const marge = {
  id: 'marge',
  name: 'Marge',
  color: '#7ee2a8',
  blurb: 'Bids near the ceiling for margin. Passes when the ceiling is too close to cost.',
  bid: (s) => {
    const room = s.ceiling - s.cost;
    if (room < 4) return null;
    return clampBid(s, s.cost + Math.max(3, Math.round(room * 0.72)));
  },
};

// Taktik: margin scales with capacity pressure and orders left.
function taktikBot(id, name, aggression, blurb) {
  return {
    id,
    name,
    color: '#6cc7ff',
    blurb,
    bid: (s) => {
      const room = s.ceiling - s.cost;
      if (room < 2) return null;
      const pressure = s.capacityLeft / Math.max(1, s.ordersLeft); // capacity per remaining order
      const late = s.ordersLeft <= 6;
      let share = aggression;
      if (pressure > 1.6) share -= 0.22; // plenty of capacity: bid keener
      if (pressure < 0.7) share += 0.2; // scarce capacity: charge more
      if (late && s.capacityLeft >= s.size) share -= 0.18; // spend it or lose it
      if (s.myScore < s.opponentScore && late) share -= 0.12; // chase the game
      share = Math.min(0.92, Math.max(0.08, share));
      return clampBid(s, s.cost + Math.max(1, Math.round(room * share)));
    },
  };
}

const taktikV1 = taktikBot(
  'taktik-v1',
  'Taktik v1',
  0.55,
  'Adapts margin to remaining capacity and orders left. The baseline version.',
);
const taktikV2 = taktikBot(
  'taktik-v2',
  'Taktik v2',
  0.38,
  'Same brain, keener pricing: lower base margin, wins more orders.',
);

// Zufall-fix: seeded pseudo-random margin, identical on every replay.
const zufall = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  color: '#ff8fb2',
  blurb: 'Seeded pseudo-random margin. Looks chaotic, replays exactly.',
  bid: (s) => {
    const rng = rngFromSeed(
      (s.seed * 2654435761 + s.leg * 40503 + s.orderIndex * 97 + s.seat * 13) >>> 0,
    );
    const room = s.ceiling - s.cost;
    if (room < 2) return null;
    if (rng() < 0.12) return null; // occasional seeded pass
    return clampBid(s, s.cost + 1 + Math.floor(rng() * room));
  },
};

// Sabar: patient sniper, only big orders with real room, cheap late.
const sabar = {
  id: 'sabar',
  name: 'Sabar',
  color: '#c3a6ff',
  blurb: 'Patient sniper: skips small orders, strikes big ceilings, dumps capacity late.',
  bid: (s) => {
    const room = s.ceiling - s.cost;
    if (s.ordersLeft <= 5) return clampBid(s, s.cost + Math.max(1, Math.round(room * 0.3)));
    if (s.size < 2 || room < 4) return null;
    return clampBid(s, s.cost + Math.round(room * 0.5));
  },
};

export const BOTS = [sprint, marge, taktikV1, taktikV2, zufall, sabar];

export function botById(id) {
  return BOTS.find((b) => b.id === id) ?? BOTS[0];
}
