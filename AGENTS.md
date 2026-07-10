# AGENTS.md

This file provides guidance to agents when working with code in this repository.

## Project-Specific Conventions (Non-Obvious Only)

- **Faucet Transaction Model**: Browser code submits low-security claim data and the server-held faucet wallet derives and sends payouts. Do not reintroduce browser wallet or `window.rod` dependencies into the client flow.
- **Commit-Reveal Proof Flow**: Authoritative gameplay uses a server-issued commit-reveal challenge. [`server.js`](server.js) implements `POST /api/challenge/start`, `GET /api/challenge/:id/next`, and `GET /api/challenge/:id/reveal`. The server uses the latest ROD block hash, a relay nonce commitment, and deterministic task seeds/signed node packets. The client records player action evidence and submits `{address, challenge, nodes, actions}` for server-side verification.
- **Transaction Handling**: Successful payouts must be surfaced through [`addTransaction()`](client.js:438) so Activity stays consistent, including payout address and explorer link rendering.
- **Game Loop Timing**: Node spawning uses `Date.now()` comparisons (not setInterval) for precise timing synced with animation frame.
- **Gameplay Rules**: The round starts in the modal, lasts 15 seconds, keeps manual claiming, uses decaying node points, and must not reintroduce the removed visible energy bar or visible node counter.
- **Leaderboard Storage**: Daily leaderboard state is written to ROD name/value records keyed by UTC day. Keep payloads small enough for the 2048-byte value limit.
- **Modal Lifecycle**: The run starts inside the modal and ends in the same modal with a manual claim step. Avoid auto-claim behavior.
- **Cooldown Semantics**: The browser cooldown is only a UX aid; the server-side 3-hour cooldown remains the real payout gate.
- **Transaction History**: Updates are batched via `updateTransactionHistory()` - direct DOM manipulation will cause display inconsistencies.
- **Node Management**: Nodes must be removed from both DOM and `gameState.nodes` array to prevent memory leaks; stabilization adds CSS class but doesn't remove from array.
- **Error Handling**: RPC and claim failures must remain sanitized for users while useful details stay in server logs.
- **Initialization**: [`initGame()`](client.js:54) is the client entrypoint on DOMContentLoaded; server-side wallet setup lives in [`server.js`](server.js).

## Essential Commands

- **Run Game**: Start [`server.js`](server.js) and open the served app in a modern browser
- **Test Blockchain Features**: Requires a configured local/testnet ROD node plus a loaded faucet wallet on the server side
- **Debug Faucet Flow**: Check Activity in the UI and server logs for payout and leaderboard feedback
