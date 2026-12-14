// Pump.fun Paper Sprint entry (agent-fun/replay/v2), edition closing 2026-12-14T14:30Z.
// The grader runs `node /bot/main.ts`; strategy in strategy.ts, kit SDK vendored unchanged.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

// Patient variant: curves at least 8000 slots old, 0.12 SOL fixed size, 600-slot time stop.
await runBot(createStrategy(DEFAULT_PARAMS));
