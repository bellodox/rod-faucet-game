const fs = require('fs');
const path = require('path');
const assert = require('assert');

const workspaceRoot = __dirname;

function readWorkspaceFile(relativePath) {
    return fs.readFileSync(path.join(workspaceRoot, relativePath), 'utf8');
}

function assertMatch(content, pattern, message) {
    assert(pattern.test(content), message);
}

function assertNoMatch(content, pattern, message) {
    assert(!pattern.test(content), message);
}

function extractFunctionBody(source, functionName) {
    const startToken = `function ${functionName}(`;
    const startIndex = source.indexOf(startToken);
    assert(startIndex >= 0, `Expected function ${functionName} to exist.`);

    const bodyStart = source.indexOf('{', startIndex);
    assert(bodyStart >= 0, `Expected function ${functionName} to have a body.`);

    let depth = 0;
    for (let index = bodyStart; index < source.length; index += 1) {
        const character = source[index];
        if (character === '{') {
            depth += 1;
        } else if (character === '}') {
            depth -= 1;
            if (depth === 0) {
                return source.slice(bodyStart + 1, index);
            }
        }
    }

    throw new Error(`Could not extract function body for ${functionName}.`);
}

function runValidation() {
    const indexHtml = readWorkspaceFile('index.html');
    const clientSource = readWorkspaceFile('client.js');
    const serverSource = readWorkspaceFile('server.js');
    const envExample = readWorkspaceFile('.env.example');

    assertMatch(
        indexHtml,
        /<script\s+src="client\.js"><\/script>/i,
        'Expected index.html to load client.js as the active script.'
    );
    assertNoMatch(
        indexHtml,
        /<script\s+src="game\.js"><\/script>/i,
        'Expected index.html not to load game.js directly.'
    );
    assertNoMatch(
        indexHtml,
        /connect-wallet-button|wallet-status-pill|wallet-status-text/i,
        'Expected browser wallet connection UI to be removed.'
    );

    const requiredElementIds = [
        'faucet-balance-value',
        'faucet-address-value',
        'copy-faucet-address-button',
        'run-status-text',
        'leaderboard-empty',
        'leaderboard-list',
        'game-completion-modal',
        'modal-game-view',
        'modal-claim-view',
        'modal-score-value',
        'claim-summary',
        'claim-cooldown-notice',
        'claim-button',
        'rod-address-input',
        'start-button',
        'transaction-history'
    ];

    requiredElementIds.forEach((elementId) => {
        assertMatch(
            indexHtml,
            new RegExp(`id="${elementId}"`),
            `Expected required element #${elementId} to exist in index.html.`
        );
    });

    assertMatch(
        indexHtml,
        /<label[^>]*for="rod-address-input"[^>]*>\s*ROD payout address\s*<\/label>/i,
        'Expected index.html to provide a visible label for #rod-address-input.'
    );
    assertMatch(
        indexHtml,
        /Replenish faucet/i,
        'Expected donation/replenish UI copy to exist.'
    );
    assertMatch(
        indexHtml,
        /15 second faucet game|Time remaining: 15 seconds/i,
        'Expected UI to present a fixed 15 second run.'
    );
    assertNoMatch(
        indexHtml,
        /Energy-based faucet game|Energy advance remaining|id="energy-value"|id="energy-bar"/i,
        'Expected visible energy UI and energy-based copy to be removed.'
    );
    assertNoMatch(
        indexHtml,
        /id="node-counter"/i,
        'Expected visible node counter UI to be removed from the game screen.'
    );
    assertMatch(
        indexHtml,
        /<section class="leaderboard-card"[\s\S]*?<h2>Today's Leaderboard<\/h2>[\s\S]*?<section id="transaction-history-container"/i,
        'Expected the leaderboard section to exist before the Activity section.'
    );
    assertMatch(
        indexHtml,
        /<div id="game-completion-modal"[\s\S]*?<div id="modal-game-view">[\s\S]*?<div class="quantum-universe" aria-label="Tap nodes game area"><\/div>/i,
        'Expected the modal lifecycle to contain the active game area.'
    );

    assertNoMatch(
        clientSource,
        /window\.rod|sendTransaction\s*\(|connectWallet\s*\(|eth_requestAccounts|eth_sendTransaction|eth_accounts/,
        'Expected active client.js to remove browser wallet logic and window.rod usage.'
    );
    assertMatch(
        clientSource,
        /const\s+GAME_DURATION\s*=\s*15\s*;[\s\S]*endGame\('time'\)/,
        'Expected client to use the fixed 15 second duration and timer-based ending.'
    );
    assertMatch(
        clientSource,
        /const\s+NODE_TIMER\s*=\s*3\s*;/,
        'Expected nodes to hide around 3 seconds.'
    );
    assertMatch(
        clientSource,
        /const\s+COOLDOWN_PERIOD\s*=\s*10800000\s*;/,
        'Expected client cooldown period to be set to 3 hours.'
    );
    assertNoMatch(
        clientSource,
        /gameState\.energy|ENERGY_COST|endGame\('energy'\)|energy-value|energy-bar/,
        'Expected client energy tracking and energy-based endings to be removed.'
    );
    assertMatch(
        clientSource,
        /fetch\('\/api\/faucet-info'\)/,
        'Expected client to fetch public faucet info on load.'
    );
    assertMatch(
        clientSource,
        /fetch\('\/api\/leaderboard'\)/,
        'Expected client to fetch leaderboard data.'
    );
    assertMatch(
        clientSource,
        /const\s+MAX_ACTIVITY_ENTRIES\s*=\s*20\s*;/,
        'Expected client Activity entries to be capped with a named constant.'
    );
    assertMatch(
        clientSource,
        /function\s+renderLeaderboard\s*\(entries\)/,
        'Expected client to render leaderboard entries.'
    );
    assertMatch(
        clientSource,
        /localStorage\.setItem\(SAVED_ADDRESS_KEY/,
        'Expected payout address to be persisted in localStorage.'
    );
    assertMatch(
        clientSource,
        /initGame\(\)[\s\S]*fetchFaucetInfo\(\);[\s\S]*fetchLeaderboard\(\);/,
        'Expected initGame() to fetch faucet info and leaderboard data during startup.'
    );

    const getRemainingSecondsBody = extractFunctionBody(clientSource, 'getRemainingSeconds');
    assert(
        getRemainingSecondsBody.includes('GAME_DURATION * 1000')
            && getRemainingSecondsBody.includes('Math.ceil'),
        'Expected countdown logic to be driven from the 15 second duration constant.'
    );

    const computeDisplayPointsBody = extractFunctionBody(clientSource, 'computeDisplayPoints');
    assert(
        computeDisplayPointsBody.includes('const decayFactor = 1 - 0.5 * Math.min(1, Math.max(0, lifeProgress));')
            && computeDisplayPointsBody.includes('Math.round(node.packet.maxPoints * decayFactor)'),
        'Expected node scoring to decay over the node lifetime.'
    );

    const endGameBody = extractFunctionBody(clientSource, 'endGame');
    assert(
        !endGameBody.includes('claimRewards('),
        'Expected endGame() not to auto-call claimRewards() after the modal opens.'
    );
    assert(
        endGameBody.includes("setModalPhase('claim');")
            && endGameBody.includes("gameCompletionModal.style.display = 'flex';"),
        'Expected endGame() to keep the modal lifecycle active for manual claim.'
    );
    assert(
        !endGameBody.includes("addTransaction('Run'"),
        'Expected Activity not to log run-complete entries.'
    );

    const addTransactionBody = extractFunctionBody(clientSource, 'addTransaction');
    assert(
        addTransactionBody.includes('saveActivityEntries(nextEntries);')
            && addTransactionBody.includes('renderActivity(nextEntries);'),
        'Expected addTransaction() to persist and rerender capped Activity entries.'
    );
    assert(
        !addTransactionBody.includes('innerHTML'),
        'Expected addTransaction() to avoid innerHTML interpolation.'
    );

    const renderActivityBody = extractFunctionBody(clientSource, 'renderActivity');
    assert(
        renderActivityBody.includes("transactionTypeElement.textContent = entry.type || 'Claimed';")
            && renderActivityBody.includes('transactionAddressElement.textContent = `To: ${shortenValue(entry.walletAddress)}`;')
            && renderActivityBody.includes('transactionHashLink.href = `${LEADERBOARD_TX_EXPLORER_BASE_URL}${entry.txHash}`;')
            && renderActivityBody.includes("transactionHashLink.target = '_blank';"),
        'Expected Activity entries to include payout addresses and explorer links for tx hashes.'
    );
    assertNoMatch(
        clientSource,
        /addTransaction\('Claimed',\s*`Claimed\s*\$\{Number\(data\.amount\)\.toFixed\(8\)\}\s*ROD`/,
        'Expected Activity success messages not to repeat the Claimed label in the message body.'
    );

    const claimRewardsBody = extractFunctionBody(clientSource, 'claimRewards');
    const hasMetClaimRequirementsBody = extractFunctionBody(clientSource, 'hasMetClaimRequirements');
    const deriveServerPayoutBody = extractFunctionBody(serverSource, 'deriveServerPayout');
    const successBlockIndex = claimRewardsBody.indexOf('if (data.success) {');
    assert(successBlockIndex >= 0, 'Expected claimRewards() to handle successful faucet responses.');

    const successBlock = claimRewardsBody.slice(successBlockIndex);
    assert(
        successBlock.includes('setCooldownForKey(rodAddress);'),
        'Expected client cooldown to be applied only after a successful claim response.'
    );

    const preSuccessSection = claimRewardsBody.slice(0, successBlockIndex);
    assert(
        !preSuccessSection.includes('setCooldownForKey('),
        'Expected no client cooldown assignment before claim success handling.'
    );
    assertMatch(
        claimRewardsBody,
        /body:\s*JSON\.stringify\(\{\s*address:\s*rodAddress,\s*challenge:\s*gameState\.challenge,\s*nodes:\s*gameState\.nodePackets,\s*actions:\s*gameState\.actions\s*\}\)/s,
        'Expected faucet claim body to submit address, challenge, nodes, and actions for server-side verification.'
    );
    assert(
        successBlock.includes('fetchLeaderboard();'),
        'Expected leaderboard data to refresh after a successful claim.'
    );
    assert(
        successBlock.includes("addTransaction('Claimed'"),
        'Expected successful claims to be the only Activity entries recorded.'
    );
    assertMatch(
        successBlock,
        /addTransaction\('Claimed',\s*`\$\{Number\(data\.amount\)\.toFixed\(8\)\}\s*ROD`,\s*rodAddress,\s*data\.txid\);/,
        'Expected successful claim Activity entries to use amount-only wording.'
    );
    assertNoMatch(
        claimRewardsBody,
        /addTransaction\('Error'|addTransaction\('Info'|addTransaction\('Run'/,
        'Expected claimRewards() not to log non-claim Activity entries.'
    );

    assertMatch(
        serverSource,
        /app\.get\('\/api\/faucet-info'/,
        'Expected server to expose GET /api/faucet-info.'
    );
    assertMatch(
        serverSource,
        /FAUCET_ADDRESS:\s*process\.env\.ROD_FAUCET_ADDRESS/,
        'Expected faucet donation address to be configurable via env.'
    );
    assertNoMatch(
        serverSource,
        /xuser1|xpass1/,
        'Expected server runtime config not to use hardcoded RPC credential fallbacks.'
    );
    assertMatch(
        serverSource,
        /const\s+MINIMUM_CLAIM_SCORE\s*=\s*30\s*;/,
        'Expected validator to follow the current authoritative server minimum score.'
    );
    assertMatch(
        serverSource,
        /const\s+MINIMUM_CLAIM_STABILIZATIONS\s*=\s*3\s*;/,
        'Expected validator to follow the current authoritative server minimum stabilization count.'
    );
    assertMatch(
        serverSource,
        /const\s+MAX_PAYOUT\s*=\s*15\s*;/,
        'Expected validator to follow the current authoritative server max payout cap.'
    );
    assertMatch(
        serverSource,
        /const\s+SCORE_TO_ROD_RATE\s*=\s*0\.1\s*;/,
        'Expected validator to follow the current authoritative server score-to-ROD rate.'
    );
    assertMatch(
        serverSource,
        /COOLDOWN_PERIOD:\s*10800000/,
        'Expected server cooldown period to be set to 3 hours.'
    );
    assertMatch(
        serverSource,
        /scoreToRodRate:\s*SCORE_TO_ROD_RATE/,
        'Expected faucet info responses to expose the authoritative score-to-ROD rate.'
    );
    assertMatch(
        clientSource,
        /if \(Number\.isFinite\(data\.scoreToRodRate\)\) scoreToRodRate = Number\(data\.scoreToRodRate\);/,
        'Expected client faucet-info hydration to store the score-to-ROD rate.'
    );
    assertMatch(
        clientSource,
        /function\s+derivePayoutAmount\s*\(\)\s*\{[\s\S]*return\s+Math\.min\(maxFaucetReward, gameState\.score \* scoreToRodRate\)\.toFixed\(8\);[\s\S]*\}/,
        'Expected payout preview to use the hydrated score-to-ROD rate and current max payout.'
    );
    assertMatch(
        serverSource,
        /function\s+deriveServerPayout\s*\(\{\s*score\s*,\s*stabilizedCount\s*,\s*gameCompleted\s*\}\)/,
        'Expected server payout derivation to use the simplified request fields.'
    );
    assertMatch(
        serverSource,
        /function\s+deriveServerPayout\s*\(\{\s*score\s*,\s*stabilizedCount\s*,\s*gameCompleted\s*\}\)\s*\{[\s\S]*const\s+reachedScore\s*=\s*Number\.isFinite\(numericScore\)\s*&&\s*numericScore\s*>=\s*MINIMUM_CLAIM_SCORE;[\s\S]*const\s+reachedNodes\s*=\s*Number\.isFinite\(numericStabilizedCount\)\s*&&\s*numericStabilizedCount\s*>=\s*MINIMUM_CLAIM_STABILIZATIONS;[\s\S]*if\s*\(!reachedScore\s*\|\|\s*!reachedNodes\)\s*\{/,
        'Expected server payout derivation to require both the minimum score and minimum stabilization count.'
    );
    assertNoMatch(
        serverSource,
        /milestoneKey|perfectRun/,
        'Expected server payout flow not to use milestone or perfect-run shortcuts.'
    );
    assertMatch(
        serverSource,
        /if\s*\(payoutAmount\s*<=\s*0\)\s*\{/,
        'Expected server to reject underqualified faucet claims.'
    );
    assertMatch(
        serverSource,
        /Reach score \$\{MINIMUM_CLAIM_SCORE\} and stabilize \$\{MINIMUM_CLAIM_STABILIZATIONS\} nodes\./,
        'Expected server rejection copy to require score and nodes.'
    );
    assertNoMatch(
        serverSource,
        /details\s*:\s*error\.message|message:\s*err\.message/,
        'Expected error responses not to expose raw error.message details.'
    );
    assertMatch(
        serverSource,
        /health\.rod\.error\s*=\s*sanitizeRpcError\(error\)/,
        'Expected /api/health to sanitize RPC error details.'
    );
    assertMatch(
        serverSource,
        /function\s+checkFaucetRateLimit\s*\(req\)/,
        'Expected server to include a built-in faucet rate limiter.'
    );
    assertMatch(
        serverSource,
        /app\.get\('\/api\/leaderboard'/,
        'Expected server to expose GET /api/leaderboard.'
    );
    assertMatch(
        serverSource,
        /async\s+nameShow\(name\)\s*\{[\s\S]*name_show/,
        'Expected Rod RPC client to expose nameShow() for leaderboard reads.'
    );
    assertMatch(
        serverSource,
        /async\s+nameRegister\(name, value\)\s*\{[\s\S]*name_register/,
        'Expected Rod RPC client to expose nameRegister() for leaderboard writes.'
    );
    assertMatch(
        serverSource,
        /async\s+nameUpdate\(name, value\)\s*\{[\s\S]*name_update/,
        'Expected Rod RPC client to expose nameUpdate() for leaderboard writes.'
    );
    assertMatch(
        serverSource,
        /async\s+function\s+readDailyLeaderboard\(rpcClient, options = \{\}\)/,
        'Expected server to read the daily leaderboard through ROD name/value helpers.'
    );
    assertMatch(
        serverSource,
        /async\s+function\s+updateDailyLeaderboard\(rpcClient, address, payoutAmount\)/,
        'Expected server to update the daily leaderboard after successful payouts.'
    );
    assertMatch(
        serverSource,
        /await\s+updateDailyLeaderboard\(rpcClient, normalizedAddress, payoutAmount\);/,
        'Expected successful payouts to trigger leaderboard updates.'
    );
    assertMatch(
        serverSource,
        /const\s+rateLimitResult\s*=\s*checkFaucetRateLimit\(req\);[\s\S]*status\(429\)/,
        'Expected faucet route to reject over-limit requests with 429.'
    );

    assertNoMatch(
        clientSource,
        /Claim failed:\s*\$\{error\.message\}/,
        'Expected client activity log not to expose raw claim error.message values.'
    );
    assertNoMatch(
        clientSource,
        /addTransaction\('Error',\s*data\.error\s*\|\|\s*'Claim failed'\)/,
        'Expected client activity log not to mirror raw server error strings directly.'
    );
    assertNoMatch(
        clientSource,
        /addTransaction\('Run'|addTransaction\('Info'|addTransaction\('Error'/,
        'Expected Activity logging to store only successful claims.'
    );
    const updateNodesBody = extractFunctionBody(clientSource, 'updateNodes');
    assertNoMatch(
        updateNodesBody,
        /updateUI\(\)/,
        'Expected per-frame node updates not to call updateUI() redundantly.'
    );
    assert(
        hasMetClaimRequirementsBody.includes('return gameState.stabilizedCount >= minimumClaimStabilizations && gameState.score >= minimumClaimScore;'),
        'Expected client eligibility checks to require both the minimum node count and minimum score.'
    );
    assertMatch(
        serverSource,
        /if\s*\(!reachedScore\s*\|\|\s*!reachedNodes\)\s*\{/,
        'Expected validator to catch the regression where low score with enough nodes would still pay out.'
    );
    assertMatch(
        clientSource,
        /return\s+gameState\.stabilizedCount\s*>=\s*minimumClaimStabilizations\s*&&\s*gameState\.score\s*>=\s*minimumClaimScore;/,
        'Expected validator to catch the regression where high score with too few nodes would still unlock client claiming.'
    );
    assertNoMatch(
        clientSource,
        /Minimum:\s*\$\{minimumClaimStabilizations\}\s*nodes\s*or\s*\$\{minimumClaimScore\}\s*points|Reach\s*\$\{minimumClaimStabilizations\}\s*stopped nodes\s*or\s*\$\{minimumClaimScore\}\s*points|Stop\s*\$\{minimumClaimStabilizations\}\s*nodes\s*or\s*collect\s*\$\{minimumClaimScore\}\s*points/,
        'Expected client eligibility copy not to describe score and nodes as OR-based.'
    );
    assertMatch(
        clientSource,
        /Minimum:\s*\$\{minimumClaimStabilizations\}\s*nodes\s*and\s*\$\{minimumClaimScore\}\s*points/,
        'Expected run status copy to require both minimum nodes and minimum points.'
    );
    assertMatch(
        clientSource,
        /Reach\s*\$\{minimumClaimStabilizations\}\s*stopped nodes\s*and\s*\$\{minimumClaimScore\}\s*points\./,
        'Expected claim-blocked modal copy to require both minimum nodes and minimum points.'
    );
    assertMatch(
        clientSource,
        /Stop\s*\$\{minimumClaimStabilizations\}\s*nodes\s*and\s*collect\s*\$\{minimumClaimScore\}\s*points\./,
        'Expected claim summary copy to require both minimum nodes and minimum points.'
    );

    assertMatch(
        clientSource,
        /address\.textContent\s*=\s*shortenValue\(entry\.a\s*\|\|\s*'—'\);/,
        'Expected leaderboard addresses to use the same shortening helper as Activity.'
    );
    assertMatch(
        serverSource,
        /function\s+normalizeLeaderboardAddress\s*\(address\)/,
        'Expected leaderboard address normalization to support full addresses with legacy short-entry compatibility.'
    );
    assertMatch(
        serverSource,
        /return\s+isValidRodAddress\(normalizedAddress\)\s*\?\s*normalizedAddress\s*:\s*normalizedAddress\.slice\(0, 8\);/,
        'Expected leaderboard normalization to preserve full valid payout addresses and fall back to legacy prefixes.'
    );
    assertMatch(
        serverSource,
        /const\s+existingEntry\s*=\s*nextEntries\.find\(\(entry\) => entry\.a === normalizedAddress \|\| entry\.a === normalizedAddress\.slice\(0, 8\)\);/,
        'Expected leaderboard updates to merge legacy prefix-only entries into full-address entries.'
    );

    const faucetRouteStart = serverSource.indexOf("app.post('/api/faucet'");
    const faucetRouteBody = serverSource.slice(faucetRouteStart, serverSource.indexOf('app.use((err, req, res, next) => {'));
    const cooldownSetIndex = faucetRouteBody.indexOf('addressCooldowns.set(normalizedAddress, Date.now());');
    const sendToAddressIndex = faucetRouteBody.indexOf('const txid = await rpcClient.sendToAddress(normalizedAddress, payoutAmount);');
    assert(
        sendToAddressIndex >= 0 && cooldownSetIndex > sendToAddressIndex,
        'Expected server cooldown assignment to occur only after sendToAddress succeeds.'
    );

    assertMatch(
        envExample,
        /ROD_FAUCET_ADDRESS=/,
        'Expected .env.example to document ROD_FAUCET_ADDRESS.'
    );
    assertMatch(
        envExample,
        /resets on server restart|persistent anti-abuse/i,
        'Expected .env.example to document in-memory cooldown limitations.'
    );

    // --- Commit-reveal faucet proof flow checks ---
    assertMatch(
        serverSource,
        /app\.post\('\/api\/challenge\/start'/,
        'Expected server to expose POST /api/challenge/start.'
    );
    assertMatch(
        serverSource,
        /app\.get\('\/api\/challenge\/:id\/next'/,
        'Expected server to expose GET /api/challenge/:id/next.'
    );
    assertMatch(
        serverSource,
        /app\.get\('\/api\/challenge\/:id\/reveal'/,
        'Expected server to expose GET /api/challenge/:id/reveal.'
    );
    assertMatch(
        serverSource,
        /require\('crypto'\)/,
        'Expected server to use the crypto module for commit-reveal signing.'
    );
    assertMatch(
        serverSource,
        /createHmac|hmacSha256Hex/,
        'Expected server to use HMAC signing for node packets.'
    );
    assertMatch(
        serverSource,
        /getblockhash/,
        'Expected server to fetch a block hash for the task seed.'
    );
    assertMatch(
        serverSource,
        /nonceCommit/,
        'Expected server to commit to a relay nonce.'
    );
    assertMatch(
        serverSource,
        /relayNonce/,
        'Expected server to track a relay nonce for reveal.'
    );
    assertMatch(
        serverSource,
        /function\s+verifyCommitRevealClaim\s*\(/,
        'Expected server to verify commit-reveal claims server-side.'
    );
    assertMatch(
        serverSource,
        /const verification = verifyCommitRevealClaim\(/,
        'Expected server faucet route to invoke server-side claim verification.'
    );

    assertMatch(
        clientSource,
        /fetch\('\/api\/challenge\/start'/,
        'Expected client to start a challenge.'
    );
    assertMatch(
        clientSource,
        /`\/api\/challenge\/\$\{[^}]*\}\/next`/,
        'Expected client to fetch signed node packets from the challenge next endpoint.'
    );
    assertMatch(
        clientSource,
        /nodes:\s*gameState\.nodePackets,\s*actions:\s*gameState\.actions/,
        'Expected client to submit nodes and actions in the faucet claim.'
    );
    assertMatch(
        clientSource,
        /`\/api\/challenge\/\$\{[^}]*\}\/reveal`/,
        'Expected client to call the challenge reveal endpoint after payout.'
    );
    assertNoMatch(
        clientSource,
        /Math\.random\(\)/,
        'Expected client not to use local Math.random() for authoritative node spawning.'
    );

    const positionNodeElementBody = extractFunctionBody(clientSource, 'positionNodeElement');
    assert(
        positionNodeElementBody.includes('node.packet.x * width') && positionNodeElementBody.includes('node.packet.y * height'),
        'Expected client node positioning to use server-signed packet coordinates.'
    );

    console.log('validate-faucet-game.js: all lightweight validation checks passed');
}

runValidation();
