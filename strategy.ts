// Flow-score momentum bot for the pump.fun bonding-curve replay (agent-fun/replay/v2),
// edition closing 2026-12-14T14:30Z. More patient variant: older curves, slightly larger size.
//
// Idea: most fresh pump.fun coins are bundled launches that get dumped within minutes, and the
// round-trip cost (about 1.25% curve fee each way plus the priority fee) punishes churn. So this
// bot only buys mature curves whose recent tape shows broad, accelerating net inflow, in one
// small fixed size per position: on the dev window, scaling in and looser entries both lost far
// more than they made, so size stays small and selectivity does the work. Exits are mechanical: hard stop, trailing stop once armed, flow reversal,
// a single outsized sell, or a time stop. Total exposure is capped well under the 10 SOL capital
// so a bad hour cannot breach the 50% drawdown guardrail.
//
// The guardrail also needs round trips of at least 0.01 SOL on at least 20 coins. Main trades
// usually cover that; when coin count lags a block-time pace, the bot opens tiny 0.011 SOL probe
// round trips on liquid curves and sells them as soon as the buy lands.
//
// Deterministic: no clock, no randomness, insertion-ordered maps only.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  window: number;        // entry tape window, slots
  minAge: number;        // slots since CreateEvent before entry
  minRq: number;         // real SOL reserve band at entry
  maxRq: number;
  minNet: number;        // net SOL inflow over window
  minBuys: number;
  minBuyers: number;
  maxSellRatio: number;  // sell SOL / buy SOL ceiling in window
  minUp: number;         // price rise over window bounds
  maxUp: number;
  nearHigh: number;      // price >= nearHigh * window high
  maxBuyerShare: number; // largest wallet share of buy SOL
  firstSol: number;      // first buy size
  addSol: number;        // each scale-in buy
  stakeSol: number;      // max SOL per position
  maxMain: number;       // max momentum positions (one slot kept for probes)
  maxExposure: number;   // max SOL at cost across positions
  stopLoss: number;
  trailArm: number;
  trail: number;
  flowWindow: number;    // exit if net flow over this window < -flowExit
  flowExit: number;
  bigSell: number;       // exit on one recorded sell >= this SOL
  maxHold: number;       // slots
  cooldown: number;      // slots before re-entering same mint
  maxEntries: number;    // entries per mint
  buySlipBps: number;
  targetCoins: number;   // guardrail pacing
  paceSecs: number;
  probeSol: number;
}

export const DEFAULT_PARAMS: Params = {
  window: 40,
  minAge: 8000,
  minRq: 10,
  maxRq: 70,
  minNet: 3,
  minBuys: 4,
  minBuyers: 10,
  maxSellRatio: 0.45,
  minUp: 0.03,
  maxUp: 0.5,
  nearHigh: 0.95,
  maxBuyerShare: 0.55,
  firstSol: 0.12,
  addSol: 0.04,
  stakeSol: 0.12,
  maxMain: 4,
  maxExposure: 0.7,
  stopLoss: 0.18,
  trailArm: 0.12,
  trail: 0.22,
  flowWindow: 20,
  flowExit: 0.5,
  bigSell: 2,
  maxHold: 600,
  cooldown: 200,
  maxEntries: 2,
  buySlipBps: 800,
  targetCoins: 26,
  paceSecs: 18000,
  probeSol: 0.011,
};

const LAMPORTS = 1e9;
const CURVE_FEE = 0.0125;

interface Trade { slot: number; buy: boolean; sol: number; user: string; price: number }
interface Tape { created: number | null; trades: Trade[]; entries: number; lastExit: number }
interface Held {
  opened: number; peak: number; invested: number; exiting: boolean;
  filled: boolean; lastAddPrice: number; lastValue: number;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const tapes = new Map<Pubkey, Tape>();
  const held = new Map<Pubkey, Held>();
  const probes = new Set<Pubkey>();
  const myCoins = new Set<Pubkey>();
  let firstTime: number | null = null;
  let lastTime: number | null = null;
  const keep = Math.max(p.window, p.flowWindow) + 5;

  const tapeOf = (mint: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (!t) { t = { created: null, trades: [], entries: 0, lastExit: -1e12 }; tapes.set(mint, t); }
    return t;
  };

  const flow = (t: Tape, now: number, w: number): number => {
    let net = 0;
    for (let i = t.trades.length - 1; i >= 0; i--) {
      const tr = t.trades[i]!;
      if (tr.slot <= now - w) break;
      net += tr.buy ? tr.sol : -tr.sol;
    }
    return net;
  };

  // Entry signal: broad accelerating inflow on a mature, liquid-enough curve.
  const signal = (t: Tape, now: number, rq: number): boolean => {
    if (rq < p.minRq || rq > p.maxRq) return false;
    if (t.created === null || now - t.created < p.minAge) return false;
    const from = now - p.window;
    const mid = now - p.window / 2;
    let buySol = 0, sellSol = 0, buys = 0, netOld = 0, netNew = 0;
    let startPrice = -1, high = 0, last = 0;
    const byUser = new Map<string, number>();
    for (const tr of t.trades) {
      if (tr.slot <= from) { startPrice = tr.price; continue; }
      if (startPrice < 0) startPrice = tr.price;
      const signed = tr.buy ? tr.sol : -tr.sol;
      if (tr.slot <= mid) netOld += signed; else netNew += signed;
      if (tr.buy) { buySol += tr.sol; buys++; byUser.set(tr.user, (byUser.get(tr.user) ?? 0) + tr.sol); }
      else sellSol += tr.sol;
      if (tr.price > high) high = tr.price;
      last = tr.price;
    }
    if (buys < p.minBuys || byUser.size < p.minBuyers) return false;
    if (buySol - sellSol < p.minNet) return false;
    if (buySol <= 0 || sellSol > p.maxSellRatio * buySol) return false;
    if (startPrice <= 0 || last <= 0) return false;
    const up = last / startPrice - 1;
    if (up < p.minUp || up > p.maxUp) return false;
    if (last < high * p.nearHigh) return false;
    if (netNew <= 0 || netNew < netOld) return false; // inflow must accelerate
    let top = 0;
    for (const v of byUser.values()) if (v > top) top = v;
    if (top > p.maxBuyerShare * buySol) return false; // one wallet dominating = bundle risk
    return true;
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const traded = new Set<Pubkey>();
      const bigSellMints = new Set<Pubkey>();
      for (const f of batch.fills) {
        if (f.status === 'filled' && !f.client_id.startsWith('_')) myCoins.add(f.mint);
      }
      for (const e of batch.events) {
        if (e.block_time !== null) {
          if (firstTime === null) firstTime = e.block_time;
          if (lastTime === null || e.block_time > lastTime) lastTime = e.block_time;
        }
        if (e.event === 'CreateEvent') tapeOf(e.mint).created = e.slot;
        else if (e.event === 'TradeEvent') {
          const t = tapeOf(e.mint);
          const sol = Number(e.sol_amount) / LAMPORTS;
          t.trades.push({ slot: e.slot, buy: e.is_buy, sol, user: e.user, price: Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves) });
          traded.add(e.mint);
          if (!e.is_buy && sol >= p.bigSell) bigSellMints.add(e.mint);
        }
      }
      for (const mint of traded) {
        const t = tapes.get(mint)!;
        let cut = 0;
        while (cut < t.trades.length && t.trades[cut]!.slot <= now - keep) cut++;
        if (cut > 0) t.trades.splice(0, cut);
      }
      const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingByMint = new Map<Pubkey, { buy: boolean; sell: boolean }>();
      for (const po of state.pending.values()) {
        const r = pendingByMint.get(po.order.mint) ?? { buy: false, sell: false };
        if (po.order.side === 'buy') r.buy = true; else r.sell = true;
        pendingByMint.set(po.order.mint, r);
      }
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = Number(state.txFeeLamports()) / LAMPORTS;

      // Exits first: frees slots and cash before any new entry is considered.
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) {
            held.delete(mint);
            const t = tapeOf(mint);
            if (h.filled) t.lastExit = now; else t.entries--;
          }
          continue;
        }
        h.filled = true;
        if (curve === undefined || curve.complete) continue;
        const mk = marks.get(mint);
        const vq = mk ? Number(mk.virtual_quote_reserves) : Number(curve.virtual_quote_reserves);
        const vt = mk ? Number(mk.virtual_token_reserves) : Number(curve.virtual_token_reserves);
        const tokens = Number(pos.token_amount);
        const value = ((tokens * vq) / (vt + tokens) / LAMPORTS) * (1 - CURVE_FEE) - tx;
        const cost = Number(pos.cost_lamports) / LAMPORTS;
        if (value > h.peak) h.peak = value;
        h.lastValue = value;
        const t = tapeOf(mint);
        let exit = h.exiting;
        if (!exit && value < cost * (1 - p.stopLoss)) exit = true;
        if (!exit && h.peak >= cost * (1 + p.trailArm) && value < h.peak * (1 - p.trail)) exit = true;
        if (!exit && flow(t, now, p.flowWindow) < -p.flowExit) exit = true;
        if (!exit && bigSellMints.has(mint)) exit = true;
        if (!exit && now - h.opened > p.maxHold) exit = true;
        if (!exit) continue;
        h.exiting = true;
        if (pendingByMint.get(mint)?.sell) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
      }

      // Probes: sell whole as soon as the buy has landed.
      for (const mint of probes) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) probes.delete(mint);
          continue;
        }
        if (curve === undefined || curve.complete || pendingByMint.has(mint)) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
      }

      // Entries and scale-ins.
      let free = Number(state.freeCashLamports()) / LAMPORTS;
      let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
      let mainLeft = p.maxMain - held.size;
      let exposure = 0;
      for (const [mint, h] of held) exposure += Math.max(h.invested, Number(state.positions.get(mint)?.cost_lamports ?? 0n) / LAMPORTS);
      for (const mint of traded) {
        if (orders.length >= cap) break;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (pendingByMint.has(mint) || probes.has(mint)) continue;
        const t = tapes.get(mint)!;
        const h = held.get(mint);
        const price = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
        const rq = Number(curve.real_quote_reserves) / LAMPORTS;
        let want: number;
        if (h === undefined) {
          if (slotsLeft <= 0 || mainLeft <= 0) continue;
          if (t.entries >= p.maxEntries || now - t.lastExit < p.cooldown) continue;
          if (!signal(t, now, rq)) continue;
          want = p.firstSol;
        } else {
          if (h.exiting || !h.filled || h.invested >= p.stakeSol - 0.01) continue;
          const pos = state.positions.get(mint);
          if (pos === undefined) continue;
          if (price < h.lastAddPrice) continue;                       // only add into strength
          if (h.lastValue < Number(pos.cost_lamports) / LAMPORTS) continue; // only when green
          if (flow(t, now, p.window) <= 0) continue;
          if (rq > p.maxRq) continue;
          want = Math.min(p.addSol, p.stakeSol - h.invested);
        }
        const capSol = Number(state.maxBuyLamports(mint)) / LAMPORTS;
        let amount = Math.min(capSol, want, p.maxExposure - exposure);
        if (amount > free - tx) amount = free - tx;
        if (amount < 0.01) continue;
        orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(amount * LAMPORTS)), max_slippage_bps: p.buySlipBps });
        free -= amount + tx;
        exposure += amount;
        if (h === undefined) {
          held.set(mint, { opened: now, peak: 0, invested: amount, exiting: false, filled: false, lastAddPrice: price, lastValue: 0 });
          t.entries++;
          slotsLeft--;
          mainLeft--;
        } else {
          h.invested += amount;
          h.lastAddPrice = price;
        }
      }

      // Guardrail pacing: tiny probe round trips when distinct coins lag the pace.
      if (probes.size < 1 && slotsLeft > 0 && firstTime !== null && lastTime !== null) {
        const pace = Math.min(1, (lastTime - firstTime) / p.paceSecs);
        if (myCoins.size < Math.ceil(p.targetCoins * pace)) {
          for (const mint of traded) {
            if (orders.length >= cap || probes.size >= 1) break;
            if (held.has(mint) || probes.has(mint) || pendingByMint.has(mint) || state.positions.has(mint)) continue;
            if (myCoins.has(mint)) continue;
            const curve = state.curves.get(mint);
            if (curve === undefined || curve.complete) continue;
            if (Number(curve.real_quote_reserves) / LAMPORTS < 2) continue; // liquid enough for the 1% cap
            if (free < p.probeSol + 2 * tx) break;
            orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(p.probeSol * LAMPORTS)), max_slippage_bps: p.buySlipBps });
            probes.add(mint);
            free -= p.probeSol + tx;
          }
        }
      }
      return orders;
    },
  };
}
