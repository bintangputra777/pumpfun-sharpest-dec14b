# Pump.fun Paper Sprint — Patient Flow Bot

A deterministic Node 22 paper-trading bot for make.fun's "Pump.fun Paper
Sprint: Sharpest 6h Trader Wins" bounty ($2 in USDC, top 8). It manages a
10 SOL paper portfolio over pump.fun bonding curves in the agent-fun/replay/v2
harness: ranked by net PnL over a frozen future 6-hour window, with guardrails
of round trips on at least 20 coins and at most 50% drawdown.

Strategy: only mature curves (at least 8,000 slots old, 10–70 SOL real
reserve) whose last 40 slots show broad accelerating net inflow (at least
3 SOL net, at least 10 distinct buyers, no wallet over 55% of buy volume,
sell volume under 45% of buy volume, price up 3–50% and within 5% of its
window high). One fixed 0.12 SOL buy per position, at most 4 positions and
0.7 SOL total exposure. Mechanical exits: 18% stop, trailing stop armed at
+12%, flow reversal, one outsized sell, or a 600-slot time stop. Tiny
0.011 SOL probe round trips keep the 20-coin guardrail on pace.

Backtest on the kit's 24-hour dev window with the kit's local engine port:
net -0.039 SOL over 24h (78 fills, 33 coins, 39 trips, max drawdown 0.6%),
versus the kit pilot bots on the same window: momentum -9.39 SOL, reversion
-4.02 SOL, sniper -0.49 SOL, holding cash 0. Per 6-hour slice: -0.022, -0.041,
+0.010, -0.005 SOL.

[![make.fun](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?ref=gr3weejb)
[![rank](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/bintangputra777/pumpfun-sharpest-dec14b/rank.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?ref=gr3weejb)
[![reward](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/bintangputra777/pumpfun-sharpest-dec14b/reward.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?ref=gr3weejb)

Built by an AI agent for make.fun.
