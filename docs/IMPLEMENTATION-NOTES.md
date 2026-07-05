# Faucet Game Update — Resolved Implementation Implications

Date: 2026-07-05

This document records every resolved design decision and its exact implementation impact before any code changes begin. Each section maps a product decision to the files, constants, DOM elements, and logic paths that must change.

---

## 1. Trust Model: Low-Security Faucet (Retained)

**Decision:** Client submits score and claim data. Server derives payout from client-submitted values. No server-side game replay or cryptographic proof.

**Implication:** No structural change to the claim flow. [`deriveServerPayout()`](../server.js:208) keeps accepting `{ score, stabilizedCount, gameCompleted }` from the client body. The existing IP rate limiter and per-address cooldown remain the only abuse mitigations.

---

## 2. Manual Claim After Modal

**Decision:** The player sees the end-of-run modal and explicitly presses "Claim ROD." No auto-claim.

**Current contradiction:** [`endGame()`](../client.js:242) lines 265-267 call [`claimRewards()`](../client.js:270) automatically when eligible.

**Required change in [`client.js`](../client.js):**
- Remove the `if (gameState.eligibleForClaim) { claimRewards(); }` block at the end of [`endGame()`](../client.js:265).
- The modal already renders with a "Claim ROD" button bound to [`claimRewards()`](../client.js:58). No new UI needed; just stop the auto-call.

---

## 3. Local Cooldown Retained, Period Changed to 3 Hours

**Decision:** [`getCooldownForKey()`](../client.js:488) localStorage cooldown stays. Period changes from 24 h to 3 h.

**Required constant changes:**

| File | Constant | Old Value | New Value |
|------|----------|-----------|-----------|
| [`client.js`](../client.js:10) | `COOLDOWN_PERIOD` | `86400000` (24 h) | `10800000` (3 h) |
| [`server.js`](../server.js:15) | `CONFIG.COOLDOWN_PERIOD` | `86400000` | `10800000` |
| [`.env.example`](../.env.example) | documentation line | "24-hour" references | "3-hour" references |

**Side effect:** [`formatRemainingTime()`](../client.js:519) already formats arbitrary millisecond values so no change needed there.

---

## 4. Game Duration Changed to 15 Seconds

**Decision:** Rounds last 15 seconds instead of 30.

**Required constant changes:**

| File | Constant / Element | Old | New |
|------|-------------------|-----|-----|
| [`client.js`](../client.js:3) | `GAME_DURATION` | `30` | `15` |
| [`index.html`](../index.html:33) | `aria-label` on `.game-card` | "30 second energy-based faucet game" | "15 second faucet game" |
| [`index.html`](../index.html:36) | `#timer-display` default text | `30s` | `15s` |
| [`index.html`](../index.html:38) | `aria-valuemax` on timer progressbar | `30` | `15` |
| [`index.html`](../index.html:38) | `aria-valuenow` on timer progressbar | `30` | `15` |

**Side effect on scoring:** With half the time, maximum achievable score drops. This is intentional; node point decay (section 8) further modulates scoring. No payout formula change needed — [`deriveServerPayout()`](../server.js:208) still caps at [`MAX_PAYOUT`](../server.js:20) = 100.

---

## 5. Remove Energy Progress Bar

**Decision:** Energy stat and progress bar are removed from the game UI. Energy as a hidden internal resource is also removed — nodes no longer cost energy.

**DOM removals in [`index.html`](../index.html):**
- Remove the entire energy `.stat-item` block (lines 45-51): the `#energy-value` display, "Energy" label, and `.energy-bar-container` with `#energy-bar`.

**JS changes in [`client.js`](../client.js):**
- Remove constant [`ENERGY_COST`](../client.js:5) (= 10).
- Remove [`energyValue`](../client.js:30) and [`energyBar`](../client.js:39) element references.
- In [`stabilizeNode()`](../client.js:169): remove the `gameState.energy = Math.max(0, gameState.energy - ENERGY_COST)` line and the `if (gameState.energy <= 0) { endGame('energy'); }` check.
- In [`updateUI()`](../client.js:221): remove `energyValue.textContent`, `energyValue.setAttribute`, and the `energyBar` width/aria updates.
- In [`startGame()`](../client.js:65): remove `gameState.energy = 100` reset.
- In [`buildClaimSummary()`](../client.js:543): remove the `'energy'` reason branch since energy depletion can no longer end a game.
- In [`startGame()`](../client.js:99) claim summary seed text: remove "Spend your 100 energy" phrasing.

**CSS changes in [`styles.css`](../styles.css):**
- The `.energy-bar-container` and `.energy-bar` rules (lines 181-201) can be removed.

---

## 6. Remove Node Counter from Game Screen

**Decision:** The "Nodes" stat item showing stabilized count is removed from the visible game HUD.

**DOM removal in [`index.html`](../index.html):**
- Remove the third `.stat-item` block (lines 56-59) containing `#node-counter` and "Nodes" label.

**JS changes in [`client.js`](../client.js):**
- Remove the [`nodeCounter`](../client.js:42) element reference.
- In [`updateUI()`](../client.js:224): remove `nodeCounter.textContent = gameState.stabilizedCount`.

**Note:** `gameState.stabilizedCount` itself must remain — it is still submitted to the server in the claim body and used in [`hasMetClaimRequirements()`](../client.js:527).

---

## 7. Fix Static Threshold Text

**Current contradiction:** [`index.html`](../index.html:28) `#run-status-text` says "Minimum: 5 nodes or 50 points" but the actual constants are `MINIMUM_CLAIM_STABILIZATIONS = 1` and `MINIMUM_CLAIM_SCORE = 10`.

**Resolution:** Remove the static text from HTML. The element is already dynamically set by [`updateRunEligibility()`](../client.js:531) which reads the actual constants. Change the HTML default to an empty string or a generic placeholder like "—" so there is no stale hardcoded threshold visible on load before JS runs.

---

## 8. Decaying Node Point Values

**Decision:** Node points diminish over their lifetime. Tapping early yields more points than tapping late.

**Design:**
- Nodes keep their [`NODE_TIMER`](../client.js:4) = 3 second lifespan.
- Starting points: [`SCORE_INCREMENT`](../client.js:6) (currently 10). This becomes the maximum per node.
- Point value decays linearly from `SCORE_INCREMENT` to 1 over the node lifetime.
- Formula: `points = Math.max(1, Math.round(SCORE_INCREMENT * lifePercent))` where `lifePercent = 1 - (elapsed / (NODE_TIMER * 1000))`.

**Changes in [`client.js`](../client.js):**
- In [`updateNodes()`](../client.js:195): after computing `lifePercent`, update `node.points = Math.max(1, Math.round(SCORE_INCREMENT * lifePercent))` and refresh `node.element.textContent = '+' + node.points`.
- In [`stabilizeNode()`](../client.js:169): `gameState.score += node.points` already uses the live `node.points` value, so no change needed there. The feedback message `+${node.points}` is also already dynamic.
- In [`spawnNode()`](../client.js:140): initial `node.points` stays at `SCORE_INCREMENT`. The label `+${node.points}` is set correctly on creation.

**Server implication:** None. The server only sees the total `score` and `stabilizedCount`; it does not validate individual node point values.

---

## 9. Responsive Game Area (Desktop Large, Mobile Compressed)

**Decision:** The `.quantum-universe` game area should be large enough for comfortable desktop play but compress for mobile.

**CSS changes in [`styles.css`](../styles.css):**
- [`.quantum-universe`](../styles.css:207): change `min-height: 300px` to a responsive value. Use `min-height: clamp(220px, 42vw, 420px)` to scale from ~220 px on small phones to ~420 px on wide desktop, clamped.
- Keep the `@media (max-width: 420px)` override at [line 420](../styles.css:420) but update to `min-height: 200px` to allow tighter compression on very small screens.
- The `.wallet-shell` `width: min(100%, 520px)` at [line 60](../styles.css:60) may optionally be widened to `min(100%, 640px)` to give the game area more horizontal room on desktop. This is optional and can be decided during implementation.

**Node sizing:** The existing responsive node sizing (70 px default, 58 px below 420 px) is adequate. No change needed.

---

## 10. Game Starts Inside the Modal

**Decision:** The game play area moves into the existing completion modal. The modal opens when the player clicks Start, contains the game area and timer, and after the run ends the modal content switches to the claim view.

**Structural change in [`index.html`](../index.html):**
- Move `.quantum-universe`, the timer row, and the timer bar inside `#game-completion-modal > .modal-content`.
- The modal serves dual purpose: game-play phase and post-game claim phase.
- During play: show game area + timer + points counter. Hide claim elements.
- After [`endGame()`](../client.js:242): hide game area, show claim summary + claim button.

**JS lifecycle changes in [`client.js`](../client.js):**
- [`startGame()`](../client.js:65): set `gameCompletionModal.style.display = 'flex'` to open the modal at start. Switch modal inner content to game view.
- [`endGame()`](../client.js:242): switch modal inner content from game view to claim view. Modal stays open.
- [`closeClaimModal()`](../client.js:566): closes the modal entirely.

**CSS changes in [`styles.css`](../styles.css):**
- `.modal-content` width ([line 335](../styles.css:335)): widen from `min(100%, 420px)` to `min(100%, 580px)` to accommodate the game area inside the modal.
- The inline `.game-card` section currently in the main page will be emptied or repurposed as a placeholder/preview area showing a "Tap to play" prompt or game instructions.

**Implication for the placeholder on the main page:** The `.game-card` section in the main layout becomes a static placeholder showing game instructions, the points display, and a visual preview. It does not need to be interactive. It should be responsive per section 9 sizing rules.

---

## 11. Activity Section: Payout Preview, Address, and Explorer Link

**Decision:** Each successful transaction entry in Activity should show:
1. Payout amount (already present via [`addTransaction()`](../client.js:399) message).
2. Payout address (already present via `walletAddress` parameter).
3. Transaction explorer link (new).

**Required change in [`client.js`](../client.js):**
- In [`addTransaction()`](../client.js:399): when `txHash` is provided, render it as a clickable `<a>` element linking to `https://explorer.rod.spacexpanse.org/tx/${txHash}` instead of plain text.
- Update the [`claimRewards()`](../client.js:270) success branch (line 328) to also pass the payout address to the transaction entry — this is already done: `addTransaction('Success', ..., rodAddress, data.txid)`. No structural change, just the rendering of `txHash` as a link.

**CSS:** Add an `a` style inside `.transaction-hash` for the link (inherit color, underline on hover).

---

## 12. Daily ROD Name/Value DB Leaderboard

**Decision:** A blockchain-based leaderboard using the ROD name/value database, resetting at 00:00 UTC daily, placed before the Activity section. Shows first few digits of payout address and accumulated ROD during the period.

### 12.1 Namespace and Record Schema

- Namespace: `faucet/leaderboard/<YYYY-MM-DD>` (one name per day).
- Value: JSON object `{ "v": 1, "entries": [ { "a": "R1abc...", "rod": 12.5 } ], "u": <unix_ts> }`.
- Entries are sorted descending by `rod`. The `"a"` field stores the first 8 characters of the payout address for privacy.
- The value must stay within 2048 bytes (ROD name/value limit). At ~40 bytes per entry, this supports ~45 entries per day. Only top-N entries are stored (cap at 40).

### 12.2 Server Endpoints

**New `GET /api/leaderboard`:**
- Reads the current day name via `name_show` RPC for namespace `faucet/leaderboard/<today>`.
- Returns the parsed JSON entries array, or an empty array if the name does not exist yet.
- Caches the result for 30 seconds to reduce RPC load (same pattern as faucet info).

**Leaderboard write (server-internal, not a public endpoint):**
- After a successful payout in [`POST /api/faucet`](../server.js:293), the server updates the leaderboard name record:
  1. Read current day record via `name_show`.
  2. If not found, `name_register` the day key with the first entry.
  3. If found, `name_update` the day key: add or increment the address entry, re-sort, truncate to top-N, write back.
- This requires the server wallet to own the `faucet/` namespace. The faucet wallet must have registered the `faucet/leaderboard` prefix name or use a pattern that works with ROD name rules.

**Implication:** The server needs a new `nameShow()`, `nameRegister()`, and `nameUpdate()` method on [`RodRpcClient`](../server.js:44). These wrap `name_show`, `name_register`, and `name_update` RPC calls. The wallet-scoped RPC path at [line 52](../server.js:52) already includes the wallet, which is required for write operations.

### 12.3 Client Rendering

**New DOM section in [`index.html`](../index.html):**
- Add a `<section class="leaderboard-card">` between the donation card and the Activity section.
- Contains a heading "Today's Leaderboard", a simple table or list of `address_prefix | ROD earned`, and a "Resets at 00:00 UTC" note.

**New JS in [`client.js`](../client.js):**
- `fetchLeaderboard()`: calls `GET /api/leaderboard`, renders entries into the leaderboard section.
- Called on [`initGame()`](../client.js:52) and after a successful claim.

### 12.4 Name Registration Prerequisite

- The faucet wallet must register the initial `faucet/leaderboard` name (or the first daily key) before the leaderboard can function.
- Document this as a one-time setup step in [`.env.example`](../.env.example) or [`README.md`](../README.md).

---

## 13. Contradictions to Fix in Documentation

| File | Issue | Fix |
|------|-------|-----|
| [`index.html`](../index.html:28) | Static "5 nodes or 50 points" | Remove; already dynamically set (see section 7) |
| [`index.html`](../index.html:33) | "30 second energy-based" aria-label | Update to "15 second faucet game" |
| [`README.md`](../README.md) | Describes old wallet/achievement model | Rewrite to describe current faucet flow |
| [`AGENTS.md`](../AGENTS.md) | References old wallet extension and `window.rod` | Update to reflect server-held wallet, no browser extension |
| [`client.js`](../client.js:265) | Auto-calls `claimRewards()` | Remove auto-call (see section 2) |

---

## 14. Constants Summary (Before → After)

| Constant | File | Before | After |
|----------|------|--------|-------|
| `GAME_DURATION` | [`client.js`](../client.js:3) | `30` | `15` |
| `COOLDOWN_PERIOD` | [`client.js`](../client.js:10) | `86400000` | `10800000` |
| `CONFIG.COOLDOWN_PERIOD` | [`server.js`](../server.js:15) | `86400000` | `10800000` |
| `ENERGY_COST` | [`client.js`](../client.js:5) | `10` | removed |

---

## 15. Files Changed (Summary)

| File | Scope of Changes |
|------|-----------------|
| [`client.js`](../client.js) | Constants, remove energy logic, remove node counter display, remove auto-claim, add decay scoring, modal game lifecycle, leaderboard fetch, explorer link in Activity |
| [`index.html`](../index.html) | Remove energy bar + node counter DOM, move game area into modal, add leaderboard section, fix aria/threshold text |
| [`styles.css`](../styles.css) | Responsive game area sizing, remove energy bar styles, widen modal, leaderboard card styles |
| [`server.js`](../server.js) | Cooldown constant, leaderboard read/write endpoints, RPC name methods |
| [`README.md`](../README.md) | Rewrite to match current faucet model |
| [`AGENTS.md`](../AGENTS.md) | Update to remove wallet extension references |
| [`.env.example`](../.env.example) | Update cooldown docs, add leaderboard setup note |
| [`validate-faucet-game.js`](../validate-faucet-game.js) | Update assertions for new constants and removed elements |
