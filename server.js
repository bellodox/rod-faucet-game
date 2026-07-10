const express = require('express');
const fetch = require('node-fetch');
const http = require('http');
const crypto = require('crypto');

const CONFIG = {
    RPC_HOST: process.env.ROD_RPC_HOST || 'localhost',
    RPC_PORT: parseInt(process.env.ROD_RPC_PORT || '11999', 10),
    RPC_USER: process.env.ROD_RPC_USER || 'user',
    RPC_PASSWORD: process.env.ROD_RPC_PASSWORD || 'pass',
    RPC_WALLET: process.env.ROD_RPC_WALLET || 'game',
    FAUCET_ADDRESS: process.env.ROD_FAUCET_ADDRESS || 'RReplaceWithFaucetDonationAddress12345',
    SERVER_PORT: parseInt(process.env.SERVER_PORT || '3000', 10),
    RPC_TIMEOUT: 10000,
    ROD_DECIMALS: 8,
    COOLDOWN_PERIOD: 10800000
};

const MINIMUM_CLAIM_SCORE = 30;
const MINIMUM_CLAIM_STABILIZATIONS = 3;
const MAX_PAYOUT = 15;
const SCORE_TO_ROD_RATE = 0.1;
const REQUEST_WINDOW_MS = 60000;
const MAX_REQUESTS_PER_WINDOW = 5;
const LEADERBOARD_CACHE_TTL_MS = 30000;
const LEADERBOARD_MAX_ENTRIES = 15;
const addressCooldowns = new Map();
const faucetRequestLimits = new Map();
const leaderboardCache = new Map();
const challenges = new Map();

const LOG_PREFIX = '[FaucetGame]';

const ROD_FINALITY_DEPTH = 0;
const RUN_DURATION_MS = 15000;
const SPAWN_INTERVAL_MS = 900;
const NODE_LIFETIME_MS = 3000;
const MAX_NODE_POINTS = 10;
const MIN_NODE_POINTS = 1;
const NODE_COUNT = Math.floor(RUN_DURATION_MS / SPAWN_INTERVAL_MS);
const NODE_MIN_SIZE = 0.06;
const NODE_MAX_SIZE = 0.12;
const CLAIM_GRACE_MS = 60000;
const CHALLENGE_TTL_MS = RUN_DURATION_MS + CLAIM_GRACE_MS;
const CHALLENGE_CLEANUP_MS = CHALLENGE_TTL_MS + 3600000;
const NODE_SIGNING_SECRET = process.env.FAUCET_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');
// Forgiving multiplier on the node hitbox radius so real (off-center/fast) clicks are accepted.
const HITBOX_TOLERANCE = 1.8;

function logInfo(message) {
    console.log(`${LOG_PREFIX} [INFO] ${new Date().toISOString()} - ${message}`);
}

function logError(message, error = null) {
    console.error(`${LOG_PREFIX} [ERROR] ${new Date().toISOString()} - ${message}`);
    if (error) {
        console.error(`${LOG_PREFIX} [ERROR] Stack: ${error.stack}`);
    }
}

function logWarn(message) {
    console.warn(`${LOG_PREFIX} [WARN] ${new Date().toISOString()} - ${message}`);
}

class RodRpcClient {
    constructor(config) {
        this.host = config.RPC_HOST;
        this.port = config.RPC_PORT;
        this.user = config.RPC_USER;
        this.password = config.RPC_PASSWORD;
        this.wallet = config.RPC_WALLET;
        this.timeout = config.RPC_TIMEOUT;
        this.baseUrl = `http://${this.host}:${this.port}/wallet/${this.wallet}`;
        this.authHeader = `Basic ${Buffer.from(`${this.user}:${this.password}`).toString('base64')}`;
    }

    async call(method, params = []) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.timeout);

        try {
            const response = await fetch(this.baseUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': this.authHeader
                },
                body: JSON.stringify({
                    jsonrpc: '1.0',
                    id: Date.now(),
                    method,
                    params
                }),
                signal: controller.signal
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const data = await response.json();
            if (data.error) {
                throw new Error(`RPC Error [${data.error.code}]: ${data.error.message}`);
            }

            return data.result;
        } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === 'AbortError') {
                throw new Error(`RPC request timeout after ${this.timeout}ms`);
            }
            throw error;
        }
    }

    async getBalance() {
        return this.call('getbalance');
    }

    async sendToAddress(address, amount) {
        const amountStr = amount.toFixed(CONFIG.ROD_DECIMALS);
        return this.call('sendtoaddress', [address, amountStr]);
    }

    async getTransaction(txid) {
        return this.call('gettransaction', [txid]);
    }

    async getBlockCount() {
        return this.call('getblockcount');
    }

    async getBlockHash(height) {
        return this.call('getblockhash', [height]);
    }

    async nameShow(name) {
        return this.call('name_show', [name]);
    }

    async nameRegister(name, value) {
        return this.call('name_register', [name, value]);
    }

    async nameUpdate(name, value) {
        return this.call('name_update', [name, value]);
    }
}

function getLeaderboardNameForDate(date = new Date()) {
    return `faucet/leaderboard/${date.toISOString().slice(0, 10)}`;
}

function buildLeaderboardValue(entries) {
    return JSON.stringify({
        v: 1,
        entries,
        u: Math.floor(Date.now() / 1000)
    });
}

function normalizeLeaderboardEntries(entries) {
    if (!Array.isArray(entries)) {
        return [];
    }

    return entries
        .filter((entry) => entry && typeof entry.a === 'string')
        .map((entry) => ({
            a: normalizeLeaderboardAddress(entry.a),
            rod: Number(Number(entry.rod || 0).toFixed(CONFIG.ROD_DECIMALS))
        }))
        .filter((entry) => Number.isFinite(entry.rod) && entry.rod > 0)
        .sort((left, right) => right.rod - left.rod)
        .slice(0, LEADERBOARD_MAX_ENTRIES);
}

function normalizeLeaderboardAddress(address) {
    if (typeof address !== 'string') {
        return '';
    }

    const normalizedAddress = address.trim();
    if (!normalizedAddress) {
        return '';
    }

    return isValidRodAddress(normalizedAddress)
        ? normalizedAddress
        : normalizedAddress.slice(0, 8);
}

function isNameNotFoundError(error) {
    return Boolean(error && typeof error.message === 'string' && error.message.toLowerCase().includes('name not found'));
}

async function readDailyLeaderboard(rpcClient, options = {}) {
    const leaderboardName = getLeaderboardNameForDate();
    const cachedEntry = leaderboardCache.get(leaderboardName);
    if (!options.bypassCache && cachedEntry && cachedEntry.expiresAt > Date.now()) {
        return cachedEntry.entries;
    }

    try {
        const result = await rpcClient.nameShow(leaderboardName);
        const parsedValue = JSON.parse(result.value || '{}');
        const entries = normalizeLeaderboardEntries(parsedValue.entries);
        leaderboardCache.set(leaderboardName, {
            entries,
            expiresAt: Date.now() + LEADERBOARD_CACHE_TTL_MS
        });
        return entries;
    } catch (error) {
        if (isNameNotFoundError(error)) {
            leaderboardCache.set(leaderboardName, {
                entries: [],
                expiresAt: Date.now() + LEADERBOARD_CACHE_TTL_MS
            });
            return [];
        }

        throw error;
    }
}

async function updateDailyLeaderboard(rpcClient, address, payoutAmount) {
    const leaderboardName = getLeaderboardNameForDate();
    const normalizedAddress = normalizeLeaderboardAddress(address);
    const entries = await readDailyLeaderboard(rpcClient, { bypassCache: true });
    const nextEntries = [...entries];
    const existingEntry = nextEntries.find((entry) => entry.a === normalizedAddress || entry.a === normalizedAddress.slice(0, 8));

    if (existingEntry) {
        existingEntry.a = normalizedAddress;
        existingEntry.rod = Number((existingEntry.rod + payoutAmount).toFixed(CONFIG.ROD_DECIMALS));
    } else {
        nextEntries.push({
            a: normalizedAddress,
            rod: Number(payoutAmount.toFixed(CONFIG.ROD_DECIMALS))
        });
    }

    const normalizedEntries = normalizeLeaderboardEntries(nextEntries);
    const serializedValue = buildLeaderboardValue(normalizedEntries);

    try {
        await rpcClient.nameShow(leaderboardName);
        await rpcClient.nameUpdate(leaderboardName, serializedValue);
    } catch (error) {
        if (!isNameNotFoundError(error)) {
            throw error;
        }

        await rpcClient.nameRegister(leaderboardName, serializedValue);
    }

    leaderboardCache.set(leaderboardName, {
        entries: normalizedEntries,
        expiresAt: Date.now() + LEADERBOARD_CACHE_TTL_MS
    });
}

function isValidRodAddress(address) {
    if (!address || typeof address !== 'string') {
        return false;
    }

    const trimmed = address.trim();
    if (!trimmed.startsWith('R')) {
        return false;
    }

    const body = trimmed.slice(1);
    if (body.length < 25 || body.length > 34) {
        return false;
    }

    return /^[123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz]+$/.test(body);
}

function getCooldownRemaining(address) {
    const lastClaimTime = addressCooldowns.get(address);
    if (!lastClaimTime) {
        return 0;
    }

    const remainingTime = CONFIG.COOLDOWN_PERIOD - (Date.now() - lastClaimTime);
    if (remainingTime <= 0) {
        addressCooldowns.delete(address);
        return 0;
    }

    return remainingTime;
}

function sanitizeRpcError(error) {
    if (!error || typeof error.message !== 'string') {
        return 'RPC unavailable';
    }

    const normalizedMessage = error.message.toLowerCase();
    if (!CONFIG.RPC_USER || !CONFIG.RPC_PASSWORD) {
        return 'RPC credentials not configured';
    }

    if (normalizedMessage.includes('timeout')) {
        return 'RPC timeout';
    }

    if (normalizedMessage.includes('econnrefused') || normalizedMessage.includes('fetch failed')) {
        return 'RPC unavailable';
    }

    if (normalizedMessage.includes('401') || normalizedMessage.includes('403') || normalizedMessage.includes('unauthorized')) {
        return 'RPC authentication failed';
    }

    return 'RPC request failed';
}

function getRequestIp(req) {
    const forwardedFor = req.headers['x-forwarded-for'];
    if (typeof forwardedFor === 'string' && forwardedFor.trim()) {
        return forwardedFor.split(',')[0].trim();
    }

    return req.ip || req.socket?.remoteAddress || 'unknown';
}

function checkFaucetRateLimit(req) {
    const requestIp = getRequestIp(req);
    const now = Date.now();
    const existingEntry = faucetRequestLimits.get(requestIp);

    if (!existingEntry || now >= existingEntry.resetAt) {
        const nextEntry = {
            count: 1,
            resetAt: now + REQUEST_WINDOW_MS
        };
        faucetRequestLimits.set(requestIp, nextEntry);
        return { limited: false, requestIp, remainingTime: 0 };
    }

    existingEntry.count += 1;
    if (existingEntry.count > MAX_REQUESTS_PER_WINDOW) {
        return {
            limited: true,
            requestIp,
            remainingTime: Math.max(0, existingEntry.resetAt - now)
        };
    }

    return { limited: false, requestIp, remainingTime: 0 };
}

function deriveServerPayout({ score, stabilizedCount, gameCompleted }) {
    if (!gameCompleted) {
        return 0;
    }

    const numericScore = Math.max(0, Math.floor(Number(score)));
    const numericStabilizedCount = Math.max(0, Math.floor(Number(stabilizedCount)));
    const reachedScore = Number.isFinite(numericScore) && numericScore >= MINIMUM_CLAIM_SCORE;
    const reachedNodes = Number.isFinite(numericStabilizedCount) && numericStabilizedCount >= MINIMUM_CLAIM_STABILIZATIONS;

    if (!reachedScore || !reachedNodes) {
        return 0;
    }

    return Math.min(MAX_PAYOUT, numericScore * SCORE_TO_ROD_RATE);
}

function buildPublicFaucetInfo(balance = null, available = true) {
    return {
        faucetAddress: CONFIG.FAUCET_ADDRESS,
        balance,
        available,
        maxPayout: MAX_PAYOUT,
        scoreToRodRate: SCORE_TO_ROD_RATE,
        minimumScore: MINIMUM_CLAIM_SCORE,
        minimumStabilizations: MINIMUM_CLAIM_STABILIZATIONS,
        cooldownHours: CONFIG.COOLDOWN_PERIOD / 3600000
    };
}

function sha256Hex(input) {
    return crypto.createHash('sha256').update(String(input), 'utf8').digest('hex');
}

function hmacSha256Hex(secret, input) {
    return crypto.createHmac('sha256', secret).update(String(input), 'utf8').digest('hex');
}

function canonicalNodeString(packet) {
    return [
        packet.challengeId,
        packet.nodeId,
        packet.spawnAt,
        packet.expiresAt,
        packet.x,
        packet.y,
        packet.size,
        packet.maxPoints
    ].join('|');
}

function signNodePacket(packet) {
    return hmacSha256Hex(NODE_SIGNING_SECRET, canonicalNodeString(packet));
}

function verifyNodePacket(packet) {
    if (!packet || typeof packet.signature !== 'string') {
        return false;
    }
    const expected = signNodePacket(packet);
    const provided = packet.signature;
    if (expected.length !== provided.length) {
        return false;
    }
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
}

function createPrng(seedHex) {
    let seed = 0;
    for (let i = 0; i + 8 <= seedHex.length; i += 8) {
        seed = (seed ^ parseInt(seedHex.slice(i, i + 8), 16)) >>> 0;
    }
    return function () {
        seed |= 0;
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function round6(value) {
    return Math.round(value * 1e6) / 1e6;
}

function generateTaskSeed(blockHash, challengeId, relayNonce) {
    return sha256Hex(`${blockHash}${challengeId}${relayNonce}`);
}

function generateNodePacket(challenge, nodeId) {
    const prng = createPrng(sha256Hex(`${challenge.taskSeed}:${nodeId}`));
    const x = round6(prng());
    const y = round6(prng());
    const size = round6(NODE_MIN_SIZE + prng() * (NODE_MAX_SIZE - NODE_MIN_SIZE));
    const maxPoints = Math.max(MIN_NODE_POINTS, MAX_NODE_POINTS - nodeId);
    const spawnAt = nodeId * SPAWN_INTERVAL_MS;
    const expiresAt = spawnAt + NODE_LIFETIME_MS;
    const packet = {
        challengeId: challenge.challengeId,
        nodeId,
        spawnAt,
        expiresAt,
        x,
        y,
        size,
        maxPoints
    };
    packet.signature = signNodePacket(packet);
    return packet;
}

function computeAwardedPoints(packet, clickTime) {
    const lifeSpan = packet.expiresAt - packet.spawnAt;
    const lifeProgress = lifeSpan > 0 ? (clickTime - packet.spawnAt) / lifeSpan : 0;
    const decayFactor = 1 - 0.5 * Math.min(1, Math.max(0, lifeProgress));
    return Math.max(MIN_NODE_POINTS, Math.round(packet.maxPoints * decayFactor));
}

function verifyCommitRevealClaim(challenge, nodes, actions) {
    if (!Array.isArray(nodes) || !Array.isArray(actions)) {
        return { valid: false, error: 'Invalid nodes or actions payload' };
    }

    const nodeByIndex = new Map();
    for (const node of nodes) {
        if (!node || typeof node !== 'object') {
            return { valid: false, error: 'Invalid node packet' };
        }
        if (node.challengeId !== challenge.challengeId) {
            return { valid: false, error: 'Node does not belong to this challenge' };
        }
        if (typeof node.nodeId !== 'number' || node.nodeId < 0 || node.nodeId >= NODE_COUNT) {
            return { valid: false, error: 'Invalid node id' };
        }
        if (!verifyNodePacket(node)) {
            return { valid: false, error: 'Invalid node signature' };
        }
        nodeByIndex.set(node.nodeId, node);
    }

    let score = 0;
    let stabilizedCount = 0;
    const countedNodeIds = new Set();

    for (const action of actions) {
        if (!action || typeof action !== 'object') {
            return { valid: false, error: 'Invalid action' };
        }
        const { nodeId, clickTime, pointerX, pointerY } = action;
        if (typeof nodeId !== 'number' || !nodeByIndex.has(nodeId)) {
            return { valid: false, error: 'Action references unknown node' };
        }
        if (typeof clickTime !== 'number' || clickTime < 0 || clickTime > RUN_DURATION_MS + NODE_LIFETIME_MS) {
            return { valid: false, error: 'Invalid action timestamp' };
        }
        if (typeof pointerX !== 'number' || typeof pointerY !== 'number' || pointerX < 0 || pointerX > 1 || pointerY < 0 || pointerY > 1) {
            return { valid: false, error: 'Invalid pointer coordinates' };
        }
        if (countedNodeIds.has(nodeId)) {
            continue;
        }
        const node = nodeByIndex.get(nodeId);
        if (clickTime < node.spawnAt || clickTime > node.expiresAt) {
            return { valid: false, error: 'Node not active at click time' };
        }
        const dx = pointerX - node.x;
        const dy = pointerY - node.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance > (node.size / 2) * HITBOX_TOLERANCE) {
            return { valid: false, error: 'Click outside node hitbox' };
        }
        countedNodeIds.add(nodeId);
        score += computeAwardedPoints(node, clickTime);
        stabilizedCount += 1;
    }

    return { valid: true, score, stabilizedCount };
}

function cleanupExpiredChallenges() {
    const now = Date.now();
    for (const [id, challenge] of challenges.entries()) {
        if (now > challenge.expiresAt + CHALLENGE_CLEANUP_MS) {
            challenges.delete(id);
        }
    }
}

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(__dirname));

app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
        const duration = Date.now() - start;
        logInfo(`${req.method} ${req.path} - ${res.statusCode} (${duration}ms)`);
    });
    next();
});

app.get('/api/health', async (req, res) => {
    const health = {
        status: 'ok',
        timestamp: new Date().toISOString(),
        server: {
            uptime: process.uptime(),
            memory: process.memoryUsage(),
            nodeVersion: process.version
        },
        rod: {
            configured: true,
            host: CONFIG.RPC_HOST,
            port: CONFIG.RPC_PORT,
            wallet: CONFIG.RPC_WALLET
        }
    };

    try {
        const rpcClient = new RodRpcClient(CONFIG);
        const blockCount = await rpcClient.getBlockCount();
        health.rod.connected = true;
        health.rod.blockCount = blockCount;
    } catch (error) {
        health.rod.connected = false;
        health.rod.error = sanitizeRpcError(error);
        health.status = 'degraded';
    }

    res.status(health.status === 'ok' ? 200 : 503).json(health);
});

app.get('/api/faucet-info', async (req, res) => {
    const rpcClient = new RodRpcClient(CONFIG);

    try {
        const balance = await rpcClient.getBalance();
        return res.status(200).json(buildPublicFaucetInfo(Number(balance), true));
    } catch (error) {
        logWarn(`Faucet info balance unavailable: ${error.message}`);
        return res.status(200).json(buildPublicFaucetInfo(null, false));
    }
});

app.get('/api/leaderboard', async (req, res) => {
    const rpcClient = new RodRpcClient(CONFIG);

    try {
        const entries = await readDailyLeaderboard(rpcClient);
        return res.status(200).json({
            success: true,
            date: getLeaderboardNameForDate().split('/').pop(),
            entries
        });
    } catch (error) {
        logWarn(`Leaderboard unavailable: ${error.message}`);
        return res.status(200).json({
            success: false,
            date: getLeaderboardNameForDate().split('/').pop(),
            entries: []
        });
    }
});

app.post('/api/challenge/start', async (req, res) => {
    const requestId = `challenge_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    try {
        cleanupExpiredChallenges();
        const rpcClient = new RodRpcClient(CONFIG);
        const blockCount = await rpcClient.getBlockCount();
        const blockHeight = blockCount - ROD_FINALITY_DEPTH;
        const blockHash = await rpcClient.getBlockHash(blockHeight);
        const challengeId = crypto.randomBytes(16).toString('hex');
        const relayNonce = crypto.randomBytes(32).toString('hex');
        const nonceCommit = sha256Hex(relayNonce);
        const taskSeed = generateTaskSeed(blockHash, challengeId, relayNonce);
        const startedAt = Date.now();
        const challenge = {
            challengeId,
            blockHeight,
            blockHash,
            relayNonce,
            nonceCommit,
            taskSeed,
            startedAt,
            expiresAt: startedAt + CHALLENGE_TTL_MS,
            nextNodeIndex: 0,
            issuedNodes: new Map(),
            verified: false,
            revealed: false,
            claimed: false
        };
        challenges.set(challengeId, challenge);
        logInfo(`${requestId} - Challenge started: id=${challengeId} height=${blockHeight}`);
        return res.status(200).json({
            challengeId,
            blockHeight,
            blockHash,
            nonceCommit,
            startedAt
        });
    } catch (error) {
        logError(`${requestId} - Challenge start failed: ${error.message}`, error);
        return res.status(503).json({
            success: false,
            error: 'Unable to start challenge. ROD node unavailable.',
            requestId
        });
    }
});

app.get('/api/challenge/:id/next', async (req, res) => {
    const challengeId = req.params.id;
    const challenge = challenges.get(challengeId);
    if (!challenge) {
        return res.status(404).json({ success: false, error: 'Challenge not found' });
    }
    if (Date.now() > challenge.expiresAt) {
        return res.status(410).json({ success: false, error: 'Challenge expired' });
    }
    if (challenge.nextNodeIndex >= NODE_COUNT) {
        return res.status(410).json({ success: false, error: 'No more nodes available' });
    }
    const nodeId = challenge.nextNodeIndex;
    const packet = generateNodePacket(challenge, nodeId);
    challenge.issuedNodes.set(nodeId, packet);
    challenge.nextNodeIndex += 1;
    logInfo(`Challenge ${challengeId} issued node ${nodeId} (${challenge.nextNodeIndex}/${NODE_COUNT})`);
    return res.status(200).json(packet);
});

app.get('/api/challenge/:id/reveal', async (req, res) => {
    const challengeId = req.params.id;
    const challenge = challenges.get(challengeId);
    if (!challenge) {
        return res.status(404).json({ success: false, error: 'Challenge not found' });
    }
    const expired = Date.now() > challenge.expiresAt;
    if (!challenge.verified && !expired) {
        return res.status(425).json({ success: false, error: 'Challenge not yet completed or expired' });
    }
    challenge.revealed = true;
    logInfo(`Challenge ${challengeId} revealed nonce`);
    return res.status(200).json({ relayNonce: challenge.relayNonce });
});

app.post('/api/faucet', async (req, res) => {
    const requestId = `faucet_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    logInfo(`${requestId} - Faucet request received: ${JSON.stringify(req.body)}`);

    const rateLimitResult = checkFaucetRateLimit(req);
    if (rateLimitResult.limited) {
        logWarn(`${requestId} - Rate limit exceeded for ${rateLimitResult.requestIp}`);
        return res.status(429).json({
            success: false,
            error: 'Too many faucet requests. Please wait before trying again.',
            retryAfter: rateLimitResult.remainingTime,
            requestId
        });
    }

    const { address, score, stabilizedCount, gameCompleted, challenge, nodes, actions } = req.body;
    const normalizedAddress = typeof address === 'string' ? address.trim() : '';

    if (!normalizedAddress) {
        logWarn(`${requestId} - Missing required field: address`);
        return res.status(400).json({
            success: false,
            error: 'Missing required field: address is required',
            requestId
        });
    }

    if (!isValidRodAddress(normalizedAddress)) {
        logWarn(`${requestId} - Invalid ROD address format: ${normalizedAddress}`);
        return res.status(400).json({
            success: false,
            error: 'Invalid ROD address format. Address must start with R and be a valid base58 encoded address.',
            requestId
        });
    }

    const cooldownRemaining = getCooldownRemaining(normalizedAddress);
    if (cooldownRemaining > 0) {
        logWarn(`${requestId} - Address ${normalizedAddress} is on cooldown for ${cooldownRemaining}ms`);
        return res.status(429).json({
            success: false,
            error: 'Cooldown active for this address. Please try again later.',
            cooldownRemaining,
            requestId
        });
    }

    const useCommitReveal = Boolean(challenge && Array.isArray(nodes) && Array.isArray(actions));
    let computedScore = score;
    let computedStabilizedCount = stabilizedCount;
    let computedGameCompleted = gameCompleted;
    let claimChallengeId = null;

    if (useCommitReveal) {
        const challengeIdFromBody = challenge && (challenge.challengeId || challenge.id);
        const commitChallenge = challenges.get(challengeIdFromBody);
        if (!commitChallenge) {
            logWarn(`${requestId} - Commit-reveal challenge not found: ${challengeIdFromBody}`);
            return res.status(400).json({
                success: false,
                error: 'Invalid or unknown challenge.',
                requestId
            });
        }
        if (commitChallenge.claimed) {
            logWarn(`${requestId} - Challenge already claimed: ${challengeIdFromBody}`);
            return res.status(400).json({
                success: false,
                error: 'Challenge already claimed.',
                requestId
            });
        }
        if (Date.now() > commitChallenge.expiresAt) {
            logWarn(`${requestId} - Challenge expired: ${challengeIdFromBody}`);
            return res.status(400).json({
                success: false,
                error: 'Challenge expired.',
                requestId
            });
        }
        const verification = verifyCommitRevealClaim(commitChallenge, nodes, actions);
        if (!verification.valid) {
            logWarn(`${requestId} - Commit-reveal verification failed: ${verification.error}`);
            return res.status(400).json({
                success: false,
                error: 'Claim verification failed.',
                requestId
            });
        }
        computedScore = verification.score;
        computedStabilizedCount = verification.stabilizedCount;
        computedGameCompleted = true;
        claimChallengeId = commitChallenge.challengeId;
        logInfo(`${requestId} - Commit-reveal verified for ${claimChallengeId}: score=${computedScore} stabilized=${computedStabilizedCount}`);
    }

    const payoutAmount = deriveServerPayout({
        score: computedScore,
        stabilizedCount: computedStabilizedCount,
        gameCompleted: computedGameCompleted
    });
    if (payoutAmount <= 0) {
        logWarn(`${requestId} - Claim rejected. Run requirements not met.`);
        return res.status(400).json({
            success: false,
            error: `Run requirements not met. Reach score ${MINIMUM_CLAIM_SCORE} and stabilize ${MINIMUM_CLAIM_STABILIZATIONS} nodes.`,
            requestId
        });
    }

    const rpcClient = new RodRpcClient(CONFIG);

    try {
        if (!CONFIG.RPC_USER || !CONFIG.RPC_PASSWORD) {
            logWarn(`${requestId} - RPC credentials missing`);
            return res.status(503).json({
                success: false,
                error: 'Faucet server is not configured yet. Please try again later.',
                requestId
            });
        }

        const balance = Number(await rpcClient.getBalance());
        logInfo(`${requestId} - Wallet balance: ${balance} ROD`);

        if (!Number.isFinite(balance) || balance < payoutAmount) {
            logWarn(`${requestId} - Insufficient wallet balance: ${balance} ROD, requested: ${payoutAmount} ROD`);
            return res.status(503).json({
                success: false,
                error: 'Faucet temporarily out of funds. Please try again later.',
                requestId
            });
        }

        logInfo(`${requestId} - Sending ${payoutAmount} ROD to ${normalizedAddress}`);
        const txid = await rpcClient.sendToAddress(normalizedAddress, payoutAmount);
        logInfo(`${requestId} - Transaction sent successfully: ${txid}`);
        addressCooldowns.set(normalizedAddress, Date.now());

        if (claimChallengeId && challenges.has(claimChallengeId)) {
            const claimedChallenge = challenges.get(claimChallengeId);
            claimedChallenge.claimed = true;
            claimedChallenge.verified = true;
        }

        try {
            await updateDailyLeaderboard(rpcClient, normalizedAddress, payoutAmount);
        } catch (leaderboardError) {
            logWarn(`${requestId} - Leaderboard update failed: ${leaderboardError.message}`);
        }

        let txConfirmed = false;
        try {
            const txInfo = await rpcClient.getTransaction(txid);
            txConfirmed = txInfo && txInfo.confirmations > 0;
        } catch (verifyError) {
            logWarn(`${requestId} - Could not verify transaction confirmation: ${verifyError.message}`);
        }

        return res.status(200).json({
            success: true,
            txid,
            amount: payoutAmount,
            address: normalizedAddress,
            confirmed: txConfirmed,
            balance: Math.max(0, balance - payoutAmount),
            challengeId: claimChallengeId,
            score: computedScore,
            stabilizedCount: computedStabilizedCount,
            requestId
        });
    } catch (error) {
        logError(`${requestId} - Faucet transaction failed: ${error.message}`, error);

        let userMessage = 'Transaction failed. Please try again later.';
        let statusCode = 500;

        if (error.message.includes('Insufficient funds')) {
            userMessage = 'Faucet temporarily out of funds.';
            statusCode = 503;
        } else if (error.message.includes('Invalid address')) {
            userMessage = 'Invalid ROD address provided.';
            statusCode = 400;
        } else if (error.message.includes('timeout') || error.message.includes('ECONNREFUSED')) {
            userMessage = 'ROD node connection failed. Please try again later.';
            statusCode = 503;
        } else if (error.message.includes('Wallet is not loaded')) {
            userMessage = 'Server faucet wallet is not loaded.';
            statusCode = 503;
        }

        return res.status(statusCode).json({
            success: false,
            error: userMessage,
            requestId
        });
    }
});

app.use((err, req, res, next) => {
    logError(`Unhandled error: ${err.message}`, err);
    res.status(500).json({
        success: false,
        error: 'Internal server error'
    });
});

app.use((req, res) => {
    logWarn(`404 Not Found: ${req.method} ${req.path}`);
    res.status(404).json({
        success: false,
        error: 'Endpoint not found',
        path: req.path
    });
});

async function startServer() {
    const server = http.createServer(app);

    server.listen(CONFIG.SERVER_PORT, () => {
        logInfo(`Server started on port ${CONFIG.SERVER_PORT}`);
        logInfo(`ROD RPC configured: ${CONFIG.RPC_HOST}:${CONFIG.RPC_PORT}/wallet/${CONFIG.RPC_WALLET}`);
        logInfo(`Faucet info endpoint: GET http://localhost:${CONFIG.SERVER_PORT}/api/faucet-info`);
        logInfo(`Faucet endpoint: POST http://localhost:${CONFIG.SERVER_PORT}/api/faucet`);
        logInfo(`Health endpoint: GET http://localhost:${CONFIG.SERVER_PORT}/api/health`);
    });

    server.on('error', (error) => {
        if (error.code === 'EADDRINUSE') {
            logError(`Port ${CONFIG.SERVER_PORT} is already in use`);
        } else {
            logError(`Server error: ${error.message}`, error);
        }
        process.exit(1);
    });

    process.on('SIGINT', () => {
        logInfo('Shutting down gracefully...');
        server.close(() => {
            logInfo('Server closed');
            process.exit(0);
        });
    });

    process.on('SIGTERM', () => {
        logInfo('Shutting down gracefully...');
        server.close(() => {
            logInfo('Server closed');
            process.exit(0);
        });
    });
}

startServer().catch((error) => {
    logError('Failed to start server:', error);
    process.exit(1);
});
