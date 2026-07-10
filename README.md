# Quantum Stabilizers

![Quantum Stabilizers mobile faucet preview](screenshots/small.jpg)

Quantum Stabilizers is a browser-based SpaceXpanse ROD faucet mini-game. A player enters a ROD payout address, starts a 15-second modal round, taps unstable nodes before they decay, and can manually claim a faucet payout if the run meets the current server thresholds.

This project intentionally uses a low-security faucet model: the browser submits run results and claim data, while the server-held faucet wallet validates the minimum requirements, derives the payout amount, sends ROD, and attempts to update the daily leaderboard in the ROD name/value database.

## Version

Current release: `0.2.0`

## Features

- 15-second modal gameplay loop with tap-to-stabilize nodes
- Decaying node points that reward faster taps
- Manual claim flow after the round ends
- Server-held faucet wallet that sends payouts through ROD Core RPC
- Authoritative server settings exposed by [`/api/faucet-info`](server.js:410)
- Commit-reveal proof flow for gameplay evidence verification
- Claim eligibility that requires both minimum score and minimum stabilized nodes
- Payout calculation based on current server score-to-ROD rate with a server cap
- Daily leaderboard stored in ROD name/value records keyed by UTC day
- Activity feed that shows only successful `Claimed` payouts with shortened addresses and explorer links
- In-memory server cooldown and lightweight IP rate limiting
- Lightweight validation script for the shipped faucet flow

### Commit-Reveal Proof Flow

To prevent client-side score manipulation, the game now uses a server-issued commit-reveal challenge:

1. The client starts a challenge via `POST /api/challenge/start`.
2. The server provides signed node packets and a challenge ID.
3. The client records player action evidence during the round.
4. The client submits `{address, challenge, nodes, actions}` to the server for verification.
5. The server verifies the evidence and computes the final score and payout.

## How the Game Works

1. Enter a valid ROD payout address in the browser.
2. Click **Start** to open the modal round.
3. Stabilize nodes before they expire. Faster taps score more points because node value decays over time.
4. After 15 seconds, the modal switches to the claim state.
5. The player can claim only if the run reached both current server thresholds:
   - minimum score
   - minimum stabilized nodes
6. The server derives the payout amount from current server settings and sends the transaction from the faucet wallet.

## Architecture Overview

### Frontend

- [`index.html`](index.html) renders the single-page UI.
- [`styles.css`](styles.css) provides the mobile-first layout, modal styling, leaderboard, and Activity presentation.
- [`client.js`](client.js) handles the game loop, modal lifecycle, faucet info fetch, leaderboard fetch, claim submission, and Activity updates.

### Backend

- [`server.js`](server.js) serves the static app and JSON API endpoints.
- The server uses a wallet-scoped ROD JSON-RPC connection at [`/wallet/${wallet}`](server.js:55).
- The server is responsible for:
  - exposing current public faucet settings through [`buildPublicFaucetInfo()`](server.js:353)
  - validating claim requests in [`/api/faucet`](server.js:442)
  - deriving payouts in [`deriveServerPayout()`](server.js:336)
  - sending ROD payouts with [`sendToAddress()`](server.js:104)
  - reading and updating the daily leaderboard with [`name_show`](server.js:117), [`name_register`](server.js:121), and [`name_update`](server.js:125)

### Data Flow

1. Browser loads the app.
2. Browser fetches faucet settings from [`/api/faucet-info`](server.js:410).
3. Browser fetches the daily leaderboard from [`/api/leaderboard`](server.js:422).
4. Player runs the game locally in the browser.
5. Browser submits a claim request to [`/api/faucet`](server.js:442).
6. Server validates the address, cooldown, thresholds, balance, and rate limit.
7. Server sends the payout and then attempts to update the daily leaderboard name/value record.

## Prerequisites

Before running locally, make sure you have:

- Node.js 14 or newer
- npm
- A local or testnet SpaceXpanse ROD Core node with RPC enabled
- A loaded faucet wallet in that ROD Core node for real payouts
- RPC credentials and wallet name prepared for local configuration

For real payouts and leaderboard writes, the configured wallet must be able to:

- answer JSON-RPC requests
- send funds
- access the wallet-scoped RPC path
- register or update daily leaderboard name/value records

Use [`.env.example`](.env.example) as the safe setup template. Do not place real secrets in documentation or source control.

## Installation

### 1. Clone the repository

```bash
git clone <your-repository-url>
cd faucet-game
```

### 2. Install dependencies

```bash
npm install
```

### 3. Create local environment configuration

Copy [`.env.example`](.env.example) to a local `.env` file.

Windows CMD:

```cmd
copy .env.example .env
```

Then edit `.env` locally and set the values required by your ROD Core instance.

The safe template includes:

- `ROD_RPC_HOST`
- `ROD_RPC_PORT`
- `ROD_RPC_USER`
- `ROD_RPC_PASSWORD`
- `ROD_RPC_WALLET`
- `ROD_FAUCET_ADDRESS`
- `SERVER_PORT`

### 4. Configure `.env`

Use [`.env.example`](.env.example) as the reference for field names and structure.

What each field is for:

- `ROD_RPC_HOST`: host running ROD Core RPC, usually `localhost`
- `ROD_RPC_PORT`: RPC port, typically `11999`
- `ROD_RPC_USER`: RPC username configured in your node
- `ROD_RPC_PASSWORD`: RPC password configured in your node
- `ROD_RPC_WALLET`: wallet name used for payouts and leaderboard writes
- `ROD_FAUCET_ADDRESS`: public replenish address shown in the UI
- `SERVER_PORT`: local HTTP port for the Express server

Important notes:

- The wallet name is used in the wallet-scoped RPC URL in [`RodRpcClient`](server.js:47).
- The replenish address is public-facing and displayed to players in the UI.
- The built-in address cooldown is in memory only and resets when the server restarts.
- Public production deployments should add persistent anti-abuse storage and stronger rate limiting.

### 5. Confirm the ROD wallet is ready

Before starting the faucet for real payouts, confirm your ROD Core setup can:

- authenticate with the configured RPC credentials
- access the configured wallet
- send transactions from that wallet
- perform name/value writes if you want the leaderboard to persist on-chain

## Running the Server

Start the server with:

```bash
npm start
```

This runs [`server.js`](server.js), which:

- serves the static frontend
- exposes [`/api/health`](server.js:379)
- exposes [`/api/faucet-info`](server.js:410)
- exposes [`/api/leaderboard`](server.js:422)
- accepts claim requests at [`/api/faucet`](server.js:442)

By default, the app runs at:

- `http://localhost:3000`

If you change `SERVER_PORT` in `.env`, use that port instead.

## Opening and Playing Locally

1. Start the server with `npm start`.
2. Open `http://localhost:3000` in a modern browser.
3. Enter a valid ROD payout address.
4. Press **Start**.
5. Tap nodes during the 15-second round.
6. When the run ends, review the claim state in the modal.
7. If the run qualifies, click **Claim** to request a payout.
8. Watch the Activity section for successful payout entries.

## Payout Rules

The payout flow is controlled by current server settings, not duplicated client constants.

### Eligibility

A claim succeeds only if the run reaches both thresholds returned by [`/api/faucet-info`](server.js:410):

- `minimumScore`
- `minimumStabilizations`

The backend enforces both checks in [`deriveServerPayout()`](server.js:336) and rejects any run that misses either threshold.

### Payout Amount

The server calculates the payout as:

- `score * scoreToRodRate`
- capped by `maxPayout`

The current public values come from [`buildPublicFaucetInfo()`](server.js:353):

- `scoreToRodRate`
- `maxPayout`
- `minimumScore`
- `minimumStabilizations`
- `cooldownHours`

### Cooldown

- A successful payout places the address on a 3-hour server cooldown.
- The cooldown is enforced server-side with in-memory storage in [`addressCooldowns`](server.js:26).
- Because the cooldown store is in memory, it resets on server restart.
- Browser cooldown state is only a UX aid and is not the real payout gate.

### Low-Security Warning

This faucet intentionally keeps a low-security client-submitted model.

That means:

- gameplay happens in the browser
- the browser submits score and stabilized node counts
- the server does basic threshold and payout validation only
- this is suitable for local testing, demos, and controlled environments, not hardened public abuse resistance

If you plan to operate it publicly, add stronger fraud controls, persistent cooldown storage, and server-verifiable gameplay protections.

## Leaderboard Behavior

The daily leaderboard is stored in the ROD name/value database and appears before Activity in the UI.

### Storage Model

- Daily key format comes from [`getLeaderboardNameForDate()`](server.js:130)
- Current key pattern: `faucet/leaderboard/YYYY-MM-DD`
- Leaderboard values are JSON built by [`buildLeaderboardValue()`](server.js:134)

### Reset Behavior

- The leaderboard is keyed by UTC date.
- It resets at `00:00 UTC` because each UTC day uses a new name.

### Write Requirements

For leaderboard persistence to work, the configured faucet wallet must be able to:

- read the current day record with [`nameShow()`](server.js:117)
- register the record with [`nameRegister()`](server.js:121) if it does not exist
- update the record with [`nameUpdate()`](server.js:125) if it already exists

If leaderboard writes fail, payout handling can still succeed because leaderboard update errors are logged and downgraded in [`/api/faucet`](server.js:528).

## Activity Behavior

The Activity section is intentionally narrower than a full transaction log.

Current behavior:

- shows only successful `Claimed` payouts
- includes a shortened payout address
- includes an explorer transaction link
- is scoped to the same UTC day as the leaderboard
- is capped at 20 entries

Successful payouts should continue to flow through [`addTransaction()`](client.js:438) so Activity rendering stays consistent.

## API Summary

- [`GET /api/health`](server.js:379): server and RPC health snapshot
- [`GET /api/faucet-info`](server.js:410): public faucet settings, balance, availability, thresholds, rate, cap, cooldown hours
- [`GET /api/leaderboard`](server.js:422): current UTC-day leaderboard
- [`POST /api/faucet`](server.js:442): claim request endpoint

## Validation

Run these commands before release or after documentation/setup changes:

```bash
node --check client.js
node --check server.js
node validate-faucet-game.js
```

What they cover:

- syntax validation for [`client.js`](client.js) and [`server.js`](server.js)
- lightweight shipped-flow assertions in [`validate-faucet-game.js`](validate-faucet-game.js)

## Troubleshooting

### RPC authentication failed

Symptoms:

- faucet info may show unavailable balance
- claims fail
- health endpoint reports authentication issues

Check:

- `ROD_RPC_USER` and `ROD_RPC_PASSWORD` in your local `.env`
- RPC auth settings in your ROD Core node
- that the server is connecting to the correct host and port

Related sanitization paths live in [`sanitizeRpcError()`](server.js:276).

### Wallet unavailable or not loaded

Symptoms:

- claims return server-side wallet errors
- payouts do not send
- leaderboard writes do not persist

Check:

- the wallet named by `ROD_RPC_WALLET` exists
- the wallet is loaded in ROD Core
- the RPC path is reaching the wallet-scoped endpoint used by [`RodRpcClient`](server.js:47)

### Faucet temporarily out of funds

Symptoms:

- claim response indicates insufficient funds or temporary unavailability

Check:

- faucet wallet balance
- whether current payout requests exceed available balance
- whether the configured replenish address in `ROD_FAUCET_ADDRESS` is the address you expect to display publicly

### Leaderboard unavailable

Symptoms:

- leaderboard shows empty or unavailable even though payouts work

Check:

- wallet ability to call `name_show`, `name_register`, and `name_update`
- that the ROD node supports name/value operations in the environment you are using
- server logs for leaderboard warnings from [`/api/leaderboard`](server.js:422) or post-payout leaderboard updates in [`/api/faucet`](server.js:528)

### Cooldown confusion during local testing

Symptoms:

- a payout address cannot claim again immediately

Check:

- the server-side cooldown applies after successful payout
- restarting the server clears the in-memory cooldown map
- browser state alone is not the authoritative cooldown source

## Release Notes Reference

Release history is tracked in [`CHANGELOG.md`](CHANGELOG.md).

## Additional Notes  

This repo was shipped over a single weekend using [SpeXcode](https://github.com/SpaceXpanse/SpeXcode) — an open-source VS Code extension for agentic engineering.

