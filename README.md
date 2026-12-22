# BotArena — replayable duels for autonomous bots

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/4carakter/botarena-20261222/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/4carakter/botarena-20261222/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

Entry for the make.fun bounty **Build BotArena: a replayable duel arena for autonomous bots**:
<https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b>

Two bot strategies bid blind on 30 sealed-bid delivery orders. Lowest valid
bid wins, profit is bid minus cost, capacity is scarce (24 units each), and
the whole sequence is played twice with seats swapped. Everything is
deterministic: same seed, same bots, same duel log — the short hash on the
arena and replay screens proves it.

![Arena](screenshots/1-arena.jpg)

## Open the app

No build step, no network. Either open `game/index.html` directly in desktop
Chrome, or serve the folder:

```sh
node serve.ts   # then open http://localhost:8080
```

## Screens

1. **Arena** — pick bot A, bot B and a seed; play, pause, step forward/back
   through all 60 orders (two legs), with both bids, winner, capacity and
   running score visible. Click any order cell to jump to it.
2. **Replay** — reopen any finished duel from its seed and step order by
   order; every order explains why it was won or lost.
3. **Leaderboard** — round-robin of all built-in bots over your seed list:
   wins/draws/losses, league points (3/1/0), average score, and every duel
   with its log hash.
4. **Version compare** — run version X and Y against the same three
   opponents on the same seeds; see the total difference and every order
   whose winner flipped.
5. **Developer** — the bot interface, how to add a bot, and JSON export /
   import of a full duel log with hash verification.

## Built-in bots

- **Sprint** — bids low (~30% of the room) to win volume.
- **Marge** — bids near the ceiling for margin; passes thin ceilings.
- **Taktik v1 / v2** — margin adapts to remaining capacity and orders left;
  v2 prices keener. The pair exists for version comparison.
- **Zufall-fix** — seeded pseudo-random margin; chaotic-looking, replays exactly.
- **Sabar** — patient sniper: skips small orders, strikes big ceilings.

## Bot interface

A bot is a JavaScript object with a `bid(state)` function returning an
integer bid or `null` to pass:

```js
const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  blurb: 'What it does, in one line.',
  bid(state) {
    // state: { seed, leg, seat, orderIndex, ordersLeft,
    //          size, ceiling, cost, capacityLeft,
    //          myScore, opponentScore, opponentCapacityLeft }
    if (state.capacityLeft < state.size) return null;
    const room = state.ceiling - state.cost;
    if (room < 3) return null;
    return state.cost + Math.round(room * 0.4);
  },
};
```

A bid is valid only above cost (3 points per capacity unit), at or below the
ceiling, with enough capacity left. Equal bids go to seat 1; leg 2 swaps seats.

## Add a bot

Add your object to `game/src/bots.js` and to the `BOTS` array — it appears in
every picker, the league and the comparison automatically. Keep it
deterministic: seed any randomness from `state.seed` (see Zufall-fix), or
replays will drift. Note `game/index.html` inlines the same source so it runs
from `file://`; re-inline after editing, or serve the folder instead.

## Tests

```sh
node tests/engine.test.mjs
```

## License

MIT — see [LICENSE](LICENSE).
