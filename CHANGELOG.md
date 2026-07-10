# Changelog

## [0.2.0] - 2026-07-10
- Implemented commit-reveal faucet proof flow: server-issued challenges (`/api/challenge/start`, `/api/challenge/:id/next`, `/api/challenge/:id/reveal`) using ROD block hash, relay nonce, and deterministic signed node packets.
- Client now submits `{address, challenge, nodes, actions}` evidence for server-side verification.
- Added static validation checks in [`validate-faucet-game.js`](validate-faucet-game.js).

## [0.1.0] - 2026-07-05

### Added
- Added a daily blockchain-backed leaderboard ahead of Activity, backed by `faucet/leaderboard/<YYYY-MM-DD>` ROD name/value records that reset at 00:00 UTC and show shortened payout addresses plus accumulated ROD.
- Expanded [`validate-faucet-game.js`](validate-faucet-game.js) lightweight validation coverage for the modal run flow, leaderboard UI, simplified claim body, and updated cooldown rules.

### Changed
- Reworked the app into a simple mobile-first SpaceXpanse faucet with no browser wallet connection and no [`window.rod`](game.js:1)-driven client flow.
- Updated the game loop to a fixed 15-second modal round with 3-second node lifetimes, decaying node point values, no energy progress bar, and no visible node counter.
- Kept the low-security faucet model intentionally unchanged: the client still submits score and claim data, the claim remains manual after the modal run, the payout preview remains visible, and the local cooldown remains a UX aid.
- Replaced wallet-connection UX with direct ROD payout address entry, visible faucet balance, visible replenish address, and copy-address UI backed by [`/api/faucet-info`](server.js:281).
- Moved claim execution fully to the server-held faucet wallet with simplified claim validation, server-side payout derivation, 3-hour in-memory per-address cooldown after payout, simple IP rate limiting, sanitized errors, and no hardcoded runtime RPC credential fallbacks.
- Tightened the claim modal viewport so Claim/Close stay reachable across desktop and mobile layouts with bounded modal height, internal scroll, and sticky actions.
- Hydrated client claim thresholds and max payout from [`/api/faucet-info`](server.js:281) so current server-side faucet settings flow through without duplicating constants in [`client.js`](client.js:383).
- Updated [`README.md`](README.md) and [`AGENTS.md`](AGENTS.md) to match the current faucet model and leaderboard-backed flow.

### Fixed
- Confirmed static validation passed with `node --check client.js && node --check server.js` and `node validate-faucet-game.js`.
- Fixed faucet claim eligibility so payouts require both the minimum score and minimum node count instead of either threshold alone.
- Aligned the end-of-run flow with the manual-claim modal lifecycle and current faucet minimum rules.
- Verified documentation and memory references against the implemented 15-second run, 3-hour cooldown, and blockchain-backed leaderboard behavior.
- Fixed Activity readability/background contrast and aligned leaderboard address shortening with the same helper used by Activity.
- Limited Activity to successful `Claimed` entries only, reset it by UTC leaderboard day, and capped persisted entries at 20.
- Confirmed no [`playwright-smoke.js`](playwright-smoke.js) browser smoke script was present; static responsive checks passed for the follow-up viewport fixes.
- Fixed Activity claim copy to avoid duplicate `Claimed` wording, hydrated payout previews from the authoritative server [`SCORE_TO_ROD_RATE`](server.js:21), and upgraded leaderboard entries to preserve full payout addresses while remaining compatible with older prefix-only records.

### Documentation
- Rewrote [`README.md`](README.md) for the 0.1.0 faucet release with a full project description, installation guide, environment setup, local run instructions, payout rules, leaderboard behavior, Activity behavior, validation commands, and troubleshooting guidance.
- Refreshed [`.env.example`](.env.example) comments to better support safe local setup without exposing secrets.

## [0.0.2] - 2026-06-30

### Added
- Server-side ROD wallet integration
- New transaction confirmation system
- Enhanced achievement rewards
- Improved error handling for blockchain interactions
- Added transaction history export functionality
- New game difficulty levels
- Added tutorial mode for new players
- Improved UI/UX for wallet connection flow
- Added support for multiple wallet providers
- New achievement badges system
- Added game statistics tracking
- Improved performance for node rendering

### Changed
- Completely rewritten game architecture
- Updated wallet connection flow to be more user-friendly
- Improved transaction handling for better reliability
- Enhanced achievement system for better progression
- Updated game loop for smoother performance
- Improved error messages for better user understanding
- Updated UI/UX for better visual feedback
- Improved game state management
- Updated achievement rewards for better balance
- Improved node spawning mechanics

### Fixed
- Fixed wallet connection issues on certain browsers
- Fixed transaction failures due to network issues
- Fixed achievement rewards not being sent properly
- Fixed game state corruption issues
- Fixed UI/UX issues on mobile devices
- Fixed performance issues with node rendering
- Fixed game crashes during high-load scenarios
- Fixed wallet disconnection issues
- Fixed transaction history display issues
- Fixed game difficulty balance issues

### Breaking Changes
- Complete rewrite of game architecture
- New wallet integration system
- Updated achievement system
- New transaction handling system
- Updated game loop implementation
- New UI/UX for wallet connection
- Updated game state management
- New achievement rewards system
- Updated node spawning mechanics

### Migration Guide
1. Backup your current game data
2. Install the new version
3. Reconnect your ROD wallet
4. Verify all achievements and rewards
5. Test all game features thoroughly

### Deployment Instructions
1. Install Node.js and npm
2. Clone the repository
3. Run `npm install` to install dependencies
4. Configure your ROD wallet settings
5. Start the server with `node server.js`
6. Access the game at `http://localhost:3000`

## [0.0.1] - 2026-06-30

### Added
- Initial release of Quantum Stabilizers game
- ROD wallet integration
- Achievement system with 5 milestones
- Real-time score tracking
- Transaction history display

### Changed
- None

### Fixed
- None
