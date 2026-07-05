# Brief

Local-only volatile memory. Noncanonical project notes; durable facts belong in [`docs/maintainer-wiki/`](docs/maintainer-wiki/).

## Project Overview
Quantum Stabilizers is a browser-based, mobile-first SpaceXpanse ROD faucet game. Players enter a ROD payout address, play a fixed 15-second modal round, then manually claim a server-executed faucet payout if they reach the minimum.

## Core Requirements
- Browser-based game with no build step
- No browser wallet connection and no client-side [`window.rod`](game.js:1) dependency in the final faucet flow
- Mobile-first faucet UI with visible balance, replenish address, copy interaction, and payout preview
- Fixed 15-second run inside the modal with 3-second nodes, decaying point values, no visible energy bar, and no visible node counter
- Address-based manual claim flow with server-side payout derivation and validation
- Daily blockchain-backed leaderboard stored in ROD name/value records and reset at 00:00 UTC
- Server-held wallet payout execution, sanitized errors, simple IP rate limiting, and temporary in-memory 3-hour per-address cooldown enforcement

## Current Status
- Release `0.1.0` is the current documented version in [`README.md`](README.md) and [`package.json`](package.json)
- The expanded [`README.md`](README.md) now covers installation, local `.env` setup, server run steps, payout rules, leaderboard behavior, Activity behavior, validation, and troubleshooting
- [`.env.example`](.env.example) is expanded as the safe local setup template for RPC, wallet, faucet address, and server port configuration
- Knowledge graph refresh completed through direct installed-plugin fallback with refreshed [`.understand-anything/knowledge-graph.json`](.understand-anything/knowledge-graph.json)
