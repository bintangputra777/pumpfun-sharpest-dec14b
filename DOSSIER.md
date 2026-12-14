# Dossier — pumpfun-sharpest-dec14b

Competition: u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe, $2 top 8,
free, closes 2026-12-14T14:30Z. Same pumpfun-replay/v2 harness as dec14a
(10 SOL, max 5 positions, 1% reserve order cap, 2-slot latency, guardrails
>=20 coins round trips, DD <=50%, prize only if net PnL > 0).

Variant: more patient (curves >=8000 slots old), 0.12 SOL fixed size,
nearHigh 0.95, 600-slot time stop, exposure cap 0.7 SOL. Same entry signal
and mechanical exits as dec14a; see that dossier for sweep method.

Results (kit dev 24h, local engine port): net -0.0394 SOL, 78 fills, 33 coins,
39 trips, 5 wins, max DD 0.6%. 6h slices: -0.0217 / -0.0412 / +0.0103 /
-0.0053. Baselines: pilot momentum -9.387, reversion -4.016, sniper -0.489,
hold cash 0. Deterministic; two identical runs verified.
