# Architecture

## System Architecture
- Single-page browser application with no backend
- Direct DOM manipulation for game rendering
- ROD wallet extension integration via `window.rod` API
- Event-driven game loop using `requestAnimationFrame`

## Source Code Paths
- `game.js` - Main game logic, wallet integration, and state management
- `index.html` - UI structure and element references
- `styles.css` - Visual styling and animations

## Key Technical Decisions
- Vanilla JavaScript (no framework) for simplicity
- `Date.now()` comparisons for timing instead of setInterval
- CSS class toggling for visual state changes
- Async/await pattern for all blockchain interactions
- Centralized game state object for all mutable data

## Component Relationships
```
index.html
├── .quantum-universe (game area)
├── .ui-panel
│   ├── #energy-value
│   ├── #score-value
│   ├── #start-button
│   ├── #connect-wallet-button
│   └── #transaction-history
└── game.js
    ├── gameState (central state)
    ├── initGame() / initWallet()
    ├── gameLoop() / spawnNode() / updateNodes()
    ├── stabilizeNode() / checkAchievements()
    └── sendTransaction() / sendReward()
```

## Critical Implementation Paths
1. **Game Loop**: `gameLoop()` → `spawnNode()` / `updateNodes()` → `requestAnimationFrame(gameLoop)`
2. **Node Stabilization**: `stabilizeNode()` → energy deduction → score update → blockchain transaction → achievement check
3. **Wallet Connection**: `connectWallet()` → `window.rod.request()` → button state update → transaction history
4. **Achievement Rewards**: `checkMilestones()` → `sendReward()` → `sendTransaction()` → history update
