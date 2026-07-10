let minimumClaimScore = 30;
let minimumClaimStabilizations = 3;
const GAME_DURATION = 15;
const NODE_TIMER = 3;
const SCORE_INCREMENT = 10;
let maxFaucetReward = 100;
let scoreToRodRate = 1;
const LOCAL_COOLDOWN_PREFIX = 'rodFaucetCooldown:';
const SAVED_ADDRESS_KEY = 'rodFaucetPayoutAddress';
const ACTIVITY_STORAGE_KEY = 'rodFaucetActivity';
const MAX_ACTIVITY_ENTRIES = 20;
const MAX_NODE_PACKETS = 64;
const COOLDOWN_PERIOD = 10800000;
const LEADERBOARD_TX_EXPLORER_BASE_URL = 'https://explorer.rod.spacexpanse.org/tx/';
let currentLeaderboardDate = getCurrentUtcDateKey();

let gameState = {
    score: 0,
    nodes: [],
    gameActive: false,
    gameCompleted: false,
    claimSubmitted: false,
    eligibleForClaim: false,
    nodeSpawnInterval: 900,
    lastSpawnTime: 0,
    gameStartTime: 0,
    stabilizedCount: 0,
    destabilizedCount: 0,
    challenge: null,
    nodePackets: [],
    actions: [],
    pendingFetch: false,
    exhausted: false,
    fetchedNodeCount: 0,
    challengePending: false,
    cooldownIntervalId: null,
    faucetBalance: null,
    faucetAddress: 'Loading faucet address…'
};

const scoreValue = document.getElementById('score-value');
const modalScoreValue = document.getElementById('modal-score-value');
const startButton = document.getElementById('start-button');
const quantumUniverse = document.querySelector('.quantum-universe');
const transactionHistory = document.getElementById('transaction-history');
const gameCompletionModal = document.getElementById('game-completion-modal');
const claimButton = document.getElementById('claim-button');
const rodAddressInput = document.getElementById('rod-address-input');
const timerDisplay = document.getElementById('timer-display');
const timerBar = document.getElementById('timer-bar');
const feedbackContainer = document.getElementById('feedback-container');
const claimSummary = document.getElementById('claim-summary');
const claimCooldownNotice = document.getElementById('claim-cooldown-notice');
const modalError = document.getElementById('modal-error');
const closeModalButton = document.getElementById('close-modal-button');
const runStatusText = document.getElementById('run-status-text');
const faucetBalanceValue = document.getElementById('faucet-balance-value');
const faucetAddressValue = document.getElementById('faucet-address-value');
const copyFaucetAddressButton = document.getElementById('copy-faucet-address-button');
const modalGameView = document.getElementById('modal-game-view');
const modalClaimView = document.getElementById('modal-claim-view');
const leaderboardEmpty = document.getElementById('leaderboard-empty');
const leaderboardList = document.getElementById('leaderboard-list');

function initGame() {
    rodAddressInput.value = localStorage.getItem(SAVED_ADDRESS_KEY) || '';
    syncActivityDate(currentLeaderboardDate);
    updateUI();
    updateRunEligibility();
    fetchFaucetInfo();
    fetchLeaderboard();
    startButton.addEventListener('click', startGame);
    claimButton.addEventListener('click', claimRewards);
    closeModalButton.addEventListener('click', closeClaimModal);
    copyFaucetAddressButton.addEventListener('click', copyFaucetAddress);
    rodAddressInput.addEventListener('input', handleAddressInput);
    updateCooldownState();
}

async function startGame() {
    if (gameState.gameActive || gameState.challengePending) {
        return;
    }

    const rodAddress = rodAddressInput.value.trim();
    if (!isValidRodAddress(rodAddress)) {
        showFeedback('Enter a valid ROD payout address first.', 'error');
        rodAddressInput.focus();
        return;
    }

    const cooldownData = getCooldownForKey(rodAddress);
    if (cooldownData) {
        showFeedback(`Cooldown active for ${formatRemainingTime(cooldownData.remainingTime)}`, 'warning');
        updateCooldownState();
        return;
    }

    localStorage.setItem(SAVED_ADDRESS_KEY, rodAddress);

    gameState.challengePending = true;
    showFeedback('Preparing run…', 'info', { duration: 800 });

    let challenge;
    try {
        const response = await fetch('/api/challenge/start', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        const data = await response.json();
        if (!response.ok || !data || !data.challengeId) {
            gameState.challengePending = false;
            showFeedback('Could not start run. Try again later.', 'error');
            return;
        }
        challenge = {
            challengeId: data.challengeId,
            blockHeight: data.blockHeight,
            blockHash: data.blockHash,
            nonceCommit: data.nonceCommit,
            startedAt: data.startedAt
        };
    } catch (error) {
        gameState.challengePending = false;
        showFeedback('Could not start run. Try again later.', 'error');
        return;
    }

    gameState.challengePending = false;
    gameState.gameActive = true;
    gameState.gameCompleted = false;
    gameState.claimSubmitted = false;
    gameState.eligibleForClaim = false;
    gameState.score = 0;
    gameState.nodes = [];
    gameState.challenge = challenge;
    gameState.nodePackets = [];
    gameState.actions = [];
    gameState.pendingFetch = false;
    gameState.exhausted = false;
    gameState.fetchedNodeCount = 0;
    gameState.lastSpawnTime = Date.now() - gameState.nodeSpawnInterval;
    gameState.gameStartTime = Date.now();
    gameState.stabilizedCount = 0;
    gameState.destabilizedCount = 0;

    quantumUniverse.innerHTML = '';
    gameCompletionModal.style.display = 'flex';
    setModalPhase('game');
    claimSummary.textContent = `Stop as many nodes as you can in ${GAME_DURATION} seconds. Faster taps score more points, and you can claim manually here after the round if you qualify.`;
    modalError.textContent = '';
    claimCooldownNotice.hidden = true;
    startButton.textContent = 'Playing…';
    startButton.disabled = true;
    rodAddressInput.disabled = true;

    updateUI();
    showFeedback('Run started. Stop nodes before they fade.', 'info');
    gameLoop();
}

function gameLoop() {
    if (!gameState.gameActive) {
        return;
    }

    const now = Date.now();

    if (getRemainingSeconds(now) <= 0) {
        updateUI(now);
        endGame('time');
        return;
    }

    maybeFetchNextNode(now);
    updateNodes(now);
    updateUI(now);
    requestAnimationFrame(gameLoop);
}

function maybeFetchNextNode(now) {
    if (gameState.exhausted || gameState.pendingFetch || !gameState.challenge) {
        return;
    }
    if (gameState.fetchedNodeCount >= MAX_NODE_PACKETS) {
        gameState.exhausted = true;
        return;
    }
    const nextSpawnOffset = gameState.fetchedNodeCount * gameState.nodeSpawnInterval;
    if (now - gameState.gameStartTime >= nextSpawnOffset) {
        fetchNextNode();
    }
}

async function fetchNextNode() {
    if (!gameState.challenge) {
        return;
    }

    gameState.pendingFetch = true;

    try {
        const response = await fetch(`/api/challenge/${gameState.challenge.challengeId}/next`);
        const packet = await response.json();

        if (!response.ok || !packet || typeof packet.nodeId !== 'number') {
            if (response.status === 410) {
                gameState.exhausted = true;
            }
            return;
        }

        if (!gameState.gameActive) {
            return;
        }

        gameState.nodePackets.push(packet);
        createNodeFromPacket(packet);
        gameState.fetchedNodeCount += 1;
    } catch (error) {
        // Network error: allow retry on the next frame.
    } finally {
        gameState.pendingFetch = false;
    }
}

function createNodeFromPacket(packet) {
    const node = {
        id: packet.nodeId,
        packet,
        stabilized: false,
        expired: false,
        element: null
    };

    const nodeElement = document.createElement('button');
    nodeElement.type = 'button';
    nodeElement.className = 'quantum-node';
    nodeElement.style.visibility = 'hidden';
    nodeElement.addEventListener('click', (event) => stabilizeNode(node.id, event));

    quantumUniverse.appendChild(nodeElement);
    node.element = nodeElement;
    gameState.nodes.push(node);

    positionNodeElement(node);
    updateNodeDisplay(node, Date.now());
}

function positionNodeElement(node) {
    const universe = quantumUniverse;
    const width = universe.clientWidth || 1;
    const height = universe.clientHeight || 1;
    const scale = Math.min(width, height);
    const diameter = Math.max(24, node.packet.size * scale);
    const centerX = Math.min(Math.max(node.packet.x * width, diameter / 2), width - diameter / 2);
    const centerY = Math.min(Math.max(node.packet.y * height, diameter / 2), height - diameter / 2);

    node.element.style.width = `${diameter}px`;
    node.element.style.height = `${diameter}px`;
    node.element.style.left = `${centerX - diameter / 2}px`;
    node.element.style.top = `${centerY - diameter / 2}px`;
    node.element.style.fontSize = `${Math.max(10, diameter * 0.28)}px`;
}

function computeDisplayPoints(node, now) {
    const elapsedOffset = now - gameState.gameStartTime - node.packet.spawnAt;
    const lifeSpan = node.packet.expiresAt - node.packet.spawnAt;
    const lifeProgress = lifeSpan > 0 ? elapsedOffset / lifeSpan : 0;
    const decayFactor = 1 - 0.5 * Math.min(1, Math.max(0, lifeProgress));
    return Math.max(1, Math.round(node.packet.maxPoints * decayFactor));
}

function updateNodeDisplay(node, now) {
    const displayPoints = computeDisplayPoints(node, now);
    const elapsedOffset = now - gameState.gameStartTime - node.packet.spawnAt;
    const lifeSpan = node.packet.expiresAt - node.packet.spawnAt;
    const lifeProgress = lifeSpan > 0 ? elapsedOffset / lifeSpan : 0;
    const lifePercent = Math.max(0, 1 - Math.min(1, Math.max(0, lifeProgress)));

    node.element.textContent = `+${displayPoints}`;
    node.element.setAttribute('aria-label', `Stop node for ${displayPoints} points`);
    node.element.style.setProperty('--life', lifePercent);
}

function stabilizeNode(nodeId, event) {
    const nodeIndex = gameState.nodes.findIndex((node) => node.id === nodeId);
    if (nodeIndex === -1 || gameState.nodes[nodeIndex].stabilized || !gameState.gameActive) {
        return;
    }

    const node = gameState.nodes[nodeIndex];
    const now = Date.now();
    const rect = quantumUniverse.getBoundingClientRect();
    const pointerX = rect.width > 0 ? (event.clientX - rect.left) / rect.width : node.packet.x;
    const pointerY = rect.height > 0 ? (event.clientY - rect.top) / rect.height : node.packet.y;
    const clickTime = now - gameState.gameStartTime;

    gameState.actions.push({
        nodeId,
        clickTime,
        pointerX,
        pointerY
    });

    const displayPoints = computeDisplayPoints(node, now);
    gameState.score += displayPoints;
    gameState.stabilizedCount += 1;
    node.stabilized = true;
    node.element.classList.add('stabilized');
    node.element.textContent = `+${displayPoints}`;
    node.element.setAttribute('aria-label', `Node stopped for ${displayPoints} points`);

    setTimeout(() => removeNode(nodeId), 180);

    updateUI();
    showFeedback(`+${displayPoints} points`, 'success', { duration: 900 });
}

function updateNodes(now = Date.now()) {
    const absoluteNow = now;

    gameState.nodes.forEach((node) => {
        if (node.stabilized || node.expired) {
            return;
        }

        const absoluteSpawn = gameState.gameStartTime + node.packet.spawnAt;
        const absoluteExpire = gameState.gameStartTime + node.packet.expiresAt;

        if (absoluteNow < absoluteSpawn) {
            node.element.style.visibility = 'hidden';
            return;
        }

        node.element.style.visibility = 'visible';

        if (absoluteNow >= absoluteExpire) {
            node.expired = true;
            gameState.destabilizedCount += 1;
            node.element.classList.add('destabilized');
            node.element.textContent = '×';
            node.element.disabled = true;
            const el = node.element;
            setTimeout(() => {
                if (el.parentNode) {
                    el.parentNode.removeChild(el);
                }
            }, 180);
            return;
        }

        updateNodeDisplay(node, now);
    });

    gameState.nodes = gameState.nodes.filter((node) => !node.expired);
}

function updateUI(now = Date.now()) {
    scoreValue.textContent = gameState.score;
    modalScoreValue.textContent = gameState.score;
    timerDisplay.textContent = `${getRemainingSeconds(now)}s`;
    timerDisplay.setAttribute('aria-label', `Time remaining: ${getRemainingSeconds(now)} seconds`);

    if (timerBar) {
        timerBar.style.width = `${getRemainingTimePercent(now)}%`;
        timerBar.parentElement.setAttribute('aria-valuenow', String(getRemainingSeconds(now)));
    }

    updateRunEligibility();
}

function endGame(reason) {
    if (!gameState.gameActive) {
        return;
    }

    gameState.gameActive = false;
    gameState.gameCompleted = true;
    gameState.eligibleForClaim = hasMetClaimRequirements();

    cleanupAllNodes();
    setModalPhase('claim');
    rodAddressInput.disabled = false;
    gameCompletionModal.style.display = 'flex';
    gameState.lastRunReason = reason;
    startButton.textContent = gameState.eligibleForClaim ? 'Claim Ready' : 'Try Again';
    startButton.disabled = false;
    claimSummary.textContent = buildClaimSummary(reason);
    modalError.textContent = '';
    claimCooldownNotice.hidden = true;
    claimButton.disabled = !gameState.eligibleForClaim;

    updateRunEligibility();
    showFeedback(gameState.eligibleForClaim ? 'Run complete. Claim your ROD.' : 'Run complete. Minimum not reached.', gameState.eligibleForClaim ? 'success' : 'warning');
}

async function claimRewards() {
    const rodAddress = rodAddressInput.value.trim();

    if (gameState.claimSubmitted) {
        showFeedback('This run already claimed.', 'warning');
        return;
    }

    if (!gameState.gameCompleted || !gameState.eligibleForClaim) {
        modalError.textContent = `Reach ${minimumClaimStabilizations} stopped nodes and ${minimumClaimScore} points.`;
        showFeedback('Claim blocked. Minimum not reached.', 'warning');
        return;
    }

    if (!isValidRodAddress(rodAddress)) {
        modalError.textContent = 'Enter a valid ROD address starting with R.';
        showFeedback('Invalid ROD address.', 'error');
        return;
    }

    const cooldownEntry = getCooldownForKey(rodAddress);
    if (cooldownEntry) {
        const cooldownMessage = `Cooldown active for ${formatRemainingTime(cooldownEntry.remainingTime)}`;
        claimCooldownNotice.hidden = false;
        claimCooldownNotice.textContent = cooldownMessage;
        modalError.textContent = cooldownMessage;
        showFeedback(cooldownMessage, 'warning');
        updateCooldownState();
        return;
    }

    try {
        claimButton.textContent = 'Sending…';
        claimButton.disabled = true;
        modalError.textContent = '';
        claimCooldownNotice.hidden = true;
        showFeedback('Sending faucet payout…', 'info');

        const response = await fetch('/api/faucet', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                address: rodAddress,
                challenge: gameState.challenge,
                nodes: gameState.nodePackets,
                actions: gameState.actions
            })
        });

        const data = await response.json();

        if (data.success) {
            gameState.claimSubmitted = true;
            setCooldownForKey(rodAddress);
            updateCooldownState();
            updateFaucetBalance(data.balance);
            addTransaction('Claimed', `${Number(data.amount).toFixed(8)} ROD`, rodAddress, data.txid);
            fetchLeaderboard();

            if (Number.isFinite(data.score)) {
                gameState.score = data.score;
            }
            if (Number.isFinite(data.stabilizedCount)) {
                gameState.stabilizedCount = data.stabilizedCount;
            }
            updateUI();

            showFeedback(data.confirmed ? `${data.amount} ROD sent` : `${data.amount} ROD sent, pending confirmation`, data.confirmed ? 'success' : 'info');
            gameCompletionModal.style.display = 'none';
            startButton.disabled = true;
            startButton.textContent = `Cooldown: ${formatRemainingTime(COOLDOWN_PERIOD)}`;

            revealChallengeNonce();
        } else {
            modalError.textContent = data.error || 'Claim failed.';
            showFeedback(data.error || 'Claim failed.', 'error');
        }
    } catch (error) {
        modalError.textContent = 'Claim failed. Try again later.';
        showFeedback('Claim failed. Try again later.', 'error');
    } finally {
        claimButton.textContent = 'Claim ROD';
        claimButton.disabled = !gameState.eligibleForClaim || gameState.claimSubmitted;
    }
}

async function revealChallengeNonce() {
    if (!gameState.challenge) {
        return;
    }

    try {
        const response = await fetch(`/api/challenge/${gameState.challenge.challengeId}/reveal`);
        if (response.ok) {
            showFeedback('Proof environment revealed.', 'info', { duration: 1400 });
        }
    } catch (error) {
        // Non-blocking: payout already succeeded.
    }
}

async function fetchLeaderboard() {
    try {
        const response = await fetch('/api/leaderboard');
        const data = await response.json();
        syncActivityDate(data.date);
        renderLeaderboard(Array.isArray(data.entries) ? data.entries : []);
    } catch (error) {
        syncActivityDate(getCurrentUtcDateKey());
        renderLeaderboard([]);
    }
}

function renderLeaderboard(entries) {
    leaderboardList.innerHTML = '';

    if (!entries.length) {
        leaderboardList.hidden = true;
        leaderboardEmpty.hidden = false;
        return;
    }

    entries.forEach((entry, index) => {
        const row = document.createElement('div');
        row.className = 'leaderboard-entry';

        const rank = document.createElement('span');
        rank.className = 'leaderboard-rank';
        rank.textContent = `#${index + 1}`;

        const address = document.createElement('span');
        address.className = 'leaderboard-address';
        address.textContent = shortenValue(entry.a || '—');

        const rod = document.createElement('span');
        rod.className = 'leaderboard-rod';
        rod.textContent = `${Number(entry.rod || 0).toFixed(8)} ROD`;

        row.append(rank, address, rod);
        leaderboardList.appendChild(row);
    });

    leaderboardEmpty.hidden = true;
    leaderboardList.hidden = false;
}

async function fetchFaucetInfo() {
    try {
        const response = await fetch('/api/faucet-info');
        const data = await response.json();
        if (Number.isFinite(data.maxPayout)) maxFaucetReward = data.maxPayout;
        if (Number.isFinite(data.scoreToRodRate)) scoreToRodRate = Number(data.scoreToRodRate);
        if (Number.isFinite(data.minimumScore)) minimumClaimScore = Number(data.minimumScore);
        if (Number.isFinite(data.minimumStabilizations)) minimumClaimStabilizations = Number(data.minimumStabilizations);
        gameState.faucetAddress = data.faucetAddress || 'Unavailable';
        updateFaucetBalance(data.balance);
        faucetAddressValue.textContent = gameState.faucetAddress;
        copyFaucetAddressButton.disabled = !data.faucetAddress;
    } catch (error) {
        faucetBalanceValue.textContent = 'Offline';
        faucetAddressValue.textContent = 'Unavailable';
        copyFaucetAddressButton.disabled = true;
    }
}

async function copyFaucetAddress() {
    if (!gameState.faucetAddress || gameState.faucetAddress === 'Unavailable') {
        return;
    }

    try {
        await navigator.clipboard.writeText(gameState.faucetAddress);
        showFeedback('Faucet address copied.', 'success');
    } catch (error) {
        showFeedback('Copy failed. Select the address manually.', 'warning');
    }
}

function handleAddressInput() {
    localStorage.setItem(SAVED_ADDRESS_KEY, rodAddressInput.value.trim());
    updateCooldownState();
}

function showFeedback(message, type = 'success', options = {}) {
    const feedback = document.createElement('div');
    feedback.className = `feedback-message feedback-${type}`;
    feedback.textContent = message;
    feedbackContainer.appendChild(feedback);

    const duration = options.duration || 2400;
    setTimeout(() => {
        feedback.style.opacity = '0';
        setTimeout(() => {
            if (feedback.parentNode) {
                feedback.parentNode.removeChild(feedback);
            }
        }, 250);
    }, duration);
}

function addTransaction(type, message, walletAddress = null, txHash = null) {
    const nextEntries = [
        {
            type: type || 'Claimed',
            message,
            walletAddress,
            txHash,
            timestamp: new Date().toISOString()
        },
        ...loadActivityEntries()
    ].slice(0, MAX_ACTIVITY_ENTRIES);

    saveActivityEntries(nextEntries);
    renderActivity(nextEntries);
}

function renderActivity(entries) {
    transactionHistory.replaceChildren();

    entries.forEach((entry) => {
        const transactionElement = document.createElement('div');
        transactionElement.className = 'transaction-entry transaction-claimed';

        const transactionTypeElement = document.createElement('div');
        transactionTypeElement.className = 'transaction-type';
        transactionTypeElement.textContent = entry.type || 'Claimed';
        transactionElement.appendChild(transactionTypeElement);

        const transactionTimestampElement = document.createElement('div');
        transactionTimestampElement.className = 'transaction-timestamp';
        transactionTimestampElement.textContent = formatActivityTimestamp(entry.timestamp);
        transactionElement.appendChild(transactionTimestampElement);

        const transactionMessageElement = document.createElement('div');
        transactionMessageElement.className = 'transaction-message';
        transactionMessageElement.textContent = entry.message;
        transactionElement.appendChild(transactionMessageElement);

        if (entry.walletAddress) {
            const transactionAddressElement = document.createElement('div');
            transactionAddressElement.className = 'transaction-address';
            transactionAddressElement.textContent = `To: ${shortenValue(entry.walletAddress)}`;
            transactionElement.appendChild(transactionAddressElement);
        }

        if (entry.txHash) {
            const transactionHashElement = document.createElement('div');
            transactionHashElement.className = 'transaction-hash';
            const transactionHashLink = document.createElement('a');
            transactionHashLink.href = `${LEADERBOARD_TX_EXPLORER_BASE_URL}${entry.txHash}`;
            transactionHashLink.target = '_blank';
            transactionHashLink.rel = 'noopener noreferrer';
            transactionHashLink.textContent = `Tx: ${shortenValue(entry.txHash)}`;
            transactionHashElement.appendChild(transactionHashLink);
            transactionElement.appendChild(transactionHashElement);
        }

        transactionHistory.appendChild(transactionElement);
    });
}

function syncActivityDate(dateKey) {
    const normalizedDateKey = /^\d{4}-\d{2}-\d{2}$/.test(dateKey || '') ? dateKey : getCurrentUtcDateKey();
    currentLeaderboardDate = normalizedDateKey;

    const activityStore = readActivityStore();
    if (activityStore.date !== normalizedDateKey) {
        saveActivityStore({
            date: normalizedDateKey,
            entries: []
        });
    }

    renderActivity(loadActivityEntries());
}

function loadActivityEntries() {
    const activityStore = readActivityStore();
    if (activityStore.date !== currentLeaderboardDate) {
        return [];
    }

    return activityStore.entries
        .filter((entry) => entry && entry.type === 'Claimed' && typeof entry.message === 'string')
        .slice(0, MAX_ACTIVITY_ENTRIES);
}

function readActivityStore() {
    try {
        const rawValue = localStorage.getItem(ACTIVITY_STORAGE_KEY);
        if (!rawValue) {
            return { date: currentLeaderboardDate, entries: [] };
        }

        const parsedValue = JSON.parse(rawValue);
        return {
            date: typeof parsedValue.date === 'string' ? parsedValue.date : currentLeaderboardDate,
            entries: Array.isArray(parsedValue.entries) ? parsedValue.entries : []
        };
    } catch (error) {
        return { date: currentLeaderboardDate, entries: [] };
    }
}

function saveActivityEntries(entries) {
    saveActivityStore({
        date: currentLeaderboardDate,
        entries
    });
}

function saveActivityStore(store) {
    localStorage.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify({
        date: store.date,
        entries: store.entries.slice(0, MAX_ACTIVITY_ENTRIES)
    }));
}

function formatActivityTimestamp(timestamp) {
    const parsedDate = new Date(timestamp);
    if (Number.isNaN(parsedDate.getTime())) {
        return '—';
    }

    return parsedDate.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
    });
}

function cleanupAllNodes() {
    gameState.nodes.forEach((node) => {
        if (node.element && node.element.parentNode === quantumUniverse) {
            quantumUniverse.removeChild(node.element);
        }
    });
    gameState.nodes = [];
}

function removeNode(nodeId) {
    const node = gameState.nodes.find((entry) => entry.id === nodeId);
    if (node && node.element && node.element.parentNode === quantumUniverse) {
        quantumUniverse.removeChild(node.element);
    }
    gameState.nodes = gameState.nodes.filter((entry) => entry.id !== nodeId);
}

function updateCooldownState() {
    if (gameState.cooldownIntervalId) {
        clearInterval(gameState.cooldownIntervalId);
        gameState.cooldownIntervalId = null;
    }

    const applyCooldownUi = () => {
        const cooldownData = getCooldownForKey(rodAddressInput.value.trim());
        if (!cooldownData) {
            if (!gameState.gameActive && !gameState.claimSubmitted) {
                startButton.disabled = false;
                startButton.textContent = gameState.gameCompleted ? 'Start Again' : 'Start';
            }
            claimCooldownNotice.hidden = true;
            return false;
        }

        const timeText = formatRemainingTime(cooldownData.remainingTime);
        startButton.disabled = true;
        startButton.textContent = `Cooldown ${timeText}`;
        claimCooldownNotice.hidden = false;
        claimCooldownNotice.textContent = `This address can claim again in ${timeText}.`;
        return true;
    };

    if (applyCooldownUi()) {
        gameState.cooldownIntervalId = setInterval(() => {
            if (!applyCooldownUi()) {
                clearInterval(gameState.cooldownIntervalId);
                gameState.cooldownIntervalId = null;
            }
        }, 1000);
    }
}

function getCooldownForKey(key) {
    if (!key) {
        return null;
    }

    const rawValue = localStorage.getItem(`${LOCAL_COOLDOWN_PREFIX}${key}`);
    if (!rawValue) {
        return null;
    }

    const lastClaimTime = Number(rawValue);
    if (!Number.isFinite(lastClaimTime)) {
        localStorage.removeItem(`${LOCAL_COOLDOWN_PREFIX}${key}`);
        return null;
    }

    const remainingTime = COOLDOWN_PERIOD - (Date.now() - lastClaimTime);
    if (remainingTime <= 0) {
        localStorage.removeItem(`${LOCAL_COOLDOWN_PREFIX}${key}`);
        return null;
    }

    return { key, remainingTime };
}

function setCooldownForKey(key) {
    if (key) {
        localStorage.setItem(`${LOCAL_COOLDOWN_PREFIX}${key}`, String(Date.now()));
    }
}

function formatRemainingTime(milliseconds) {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${hours}h ${minutes}m ${seconds}s`;
}

function hasMetClaimRequirements() {
    return gameState.stabilizedCount >= minimumClaimStabilizations && gameState.score >= minimumClaimScore;
}

function updateRunEligibility() {
    const eligible = hasMetClaimRequirements();
    gameState.eligibleForClaim = eligible;
    runStatusText.textContent = eligible
        ? `Ready · ${derivePayoutAmount()} ROD queued`
        : `Minimum: ${minimumClaimStabilizations} nodes and ${minimumClaimScore} points`;
}

function derivePayoutAmount() {
    return Math.min(maxFaucetReward, gameState.score * scoreToRodRate).toFixed(8);
}

function buildClaimSummary(reason) {
    const reasonText = reason === 'time' ? 'Time up.' : 'Run stopped.';
    const eligibilityText = gameState.eligibleForClaim
        ? `Sending ${derivePayoutAmount()} ROD from ${gameState.score} points.`
        : `Minimum not reached. Stop ${minimumClaimStabilizations} nodes and collect ${minimumClaimScore} points.`;
    return `${reasonText} ${eligibilityText}`;
}

function getCurrentUtcDateKey() {
    return new Date().toISOString().slice(0, 10);
}

function getRemainingSeconds(now = Date.now()) {
    const elapsedMilliseconds = now - gameState.gameStartTime;
    const remainingMilliseconds = Math.max(0, (GAME_DURATION * 1000) - elapsedMilliseconds);
    return Math.ceil(remainingMilliseconds / 1000);
}

function getRemainingTimePercent(now = Date.now()) {
    return (getRemainingSeconds(now) / GAME_DURATION) * 100;
}

function updateFaucetBalance(balance) {
    gameState.faucetBalance = Number.isFinite(Number(balance)) ? Number(balance) : null;
    faucetBalanceValue.textContent = gameState.faucetBalance === null ? 'Unavailable' : `${gameState.faucetBalance.toFixed(8)} ROD`;
}

function setModalPhase(phase) {
    const isGamePhase = phase === 'game';
    modalGameView.hidden = !isGamePhase;
    modalClaimView.hidden = isGamePhase;
    claimButton.hidden = isGamePhase;
    modalError.textContent = '';
    if (isGamePhase) {
        document.getElementById('claim-title').textContent = 'Round in progress';
        closeModalButton.textContent = 'Close';
        claimButton.disabled = true;
        return;
    }

    document.getElementById('claim-title').textContent = 'Run complete';
    claimButton.hidden = false;
    claimButton.disabled = !gameState.eligibleForClaim || gameState.claimSubmitted;
    closeModalButton.textContent = 'Close';
}

function closeClaimModal() {
    if (gameState.gameActive) {
        gameState.gameActive = false;
        cleanupAllNodes();
        rodAddressInput.disabled = false;
        startButton.disabled = false;
        startButton.textContent = 'Start';
    }
    gameCompletionModal.style.display = 'none';
}

function shortenValue(value) {
    if (!value || value.length < 14) {
        return value || '—';
    }
    return `${value.slice(0, 7)}…${value.slice(-5)}`;
}

function isValidRodAddress(address) {
    return /^R[123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz]{25,34}$/.test(address);
}

window.addEventListener('DOMContentLoaded', initGame);
