# Context

Local-only volatile memory. Noncanonical current-state notes; durable facts belong in [`docs/maintainer-wiki/`](docs/maintainer-wiki/).

## Current Work
- Volatile Carbon Memory refreshed after the `0.1.0` release documentation update and knowledge graph regeneration
- Release documentation now matches the shipped faucet flow and local setup path

## Recent Changes
- Final design removed browser wallet connection and client-side [`window.rod`](game.js:1) requirements
- Faucet flow uses direct ROD payout address entry, visible faucet balance, visible replenish/copy UI, and a visible payout preview
- Game flow now runs for a fixed 15 seconds inside the modal; nodes last 3 seconds, points decay over time, and the visible energy bar and node counter were removed
- The claim remains manual after the modal run, while the low-security client-submitted score/claim model remains intentional
- Server exposes [`/api/faucet-info`](server.js:281) and [`/api/leaderboard`](server.js:312), uses a server-held wallet, updates the daily ROD name/value leaderboard, and enforces a 3-hour in-memory per-address cooldown after payout
- Follow-up UI fixes tightened the modal viewport so Claim/Close stay visible via bounded height, internal scroll, sticky actions, and mobile-safe sizing
- Activity now records only successful `Claimed` entries, resets with the leaderboard UTC day, and persists a maximum of 20 entries; leaderboard addresses use the same shortening helper as Activity
- Client claim thresholds and max payout now hydrate from current [`/api/faucet-info`](server.js:281) values so server-side faucet setting edits remain authoritative
- Runtime RPC credentials no longer have hardcoded fallback defaults, and [`.env.example`](.env.example) documents the faucet and leaderboard setup limits
- Validation passed via `node --check client.js && node --check server.js` and `node validate-faucet-game.js`; no [`playwright-smoke.js`](playwright-smoke.js) browser smoke script was present, and static responsive checks passed
- [`README.md`](README.md) was expanded into a full install/run guide for release `0.1.0`, and [`CHANGELOG.md`](CHANGELOG.md) records `0.1.0` dated `2026-07-05`
- [`package.json`](package.json) and [`package-lock.json`](package-lock.json) now carry version `0.1.0`
- Direct installed-plugin fallback refreshed [`.understand-anything/knowledge-graph.json`](.understand-anything/knowledge-graph.json) to 6,621 bytes; [`.understand-anything/meta.json`](.understand-anything/meta.json) records `lastAnalyzedAt = 2026-07-05T19:45:26.098Z` and `analyzedFiles = 12`
- [`.understand-anything/config.json`](.understand-anything/config.json) records `autoUpdate = true` and `routeUsed = direct-installed-plugin-fallback`; [`.understand-anything/intermediate/review.json`](.understand-anything/intermediate/review.json) reports no issues or warnings
- Existing running server terminal was intentionally left undisturbed

## Next Steps
- No immediate follow-up items; reopen for production hardening, leaderboard operations, or future post-`0.1.0` work
