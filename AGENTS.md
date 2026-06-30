# AGENTS.md

This file provides guidance to agents when working with code in this repository.

## Project-Specific Conventions (Non-Obvious Only)

- **ROD Wallet Integration**: All blockchain interactions MUST use `window.rod` API (not standard web3). Wallet connection is required for score updates and reward distribution.
- **Transaction Handling**: Score updates and achievement rewards are sent via custom `sendTransaction()` function - direct blockchain calls will bypass game state tracking.
- **Game Loop Timing**: Node spawning uses `Date.now()` comparisons (not setInterval) for precise timing synced with animation frame.
- **Achievement System**: Achievements unlock based on specific node counts and score thresholds - modifying these values requires updating both game logic and reward amounts.
- **Wallet Connection Flow**: Always show loading states during wallet connection; never leave button in intermediate state on error.
- **Transaction History**: Updates are batched via `updateTransactionHistory()` - direct DOM manipulation will cause display inconsistencies.
- **Node Management**: Nodes must be removed from both DOM and `gameState.nodes` array to prevent memory leaks; stabilization adds CSS class but doesn't remove from array.
- **DOM Element Naming**: Variables follow `[elementName]Value` pattern for display elements (e.g., `energyValue`, `scoreValue`).
- **Error Handling**: Blockchain errors are caught and added to transaction history - never allow unhandled promise rejections in wallet functions.
- **Initialization**: Both `initGame()` and `initWallet()` MUST be called on DOMContentLoaded - calling them separately breaks wallet integration.

## Essential Commands

- **Run Game**: Open `index.html` in modern browser with ROD wallet extension installed
- **Test Blockchain Features**: Requires ROD wallet (SpaceXpanse) connected to local/testnet node
- **Debug Wallet**: Check transaction history div for all blockchain interaction feedback