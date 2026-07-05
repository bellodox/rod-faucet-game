const express = require('express');
const fetch = require('node-fetch');
const http = require('http');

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

const LOG_PREFIX = '[FaucetGame]';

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

    const { address, score, stabilizedCount, gameCompleted } = req.body;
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

    const payoutAmount = deriveServerPayout({ score, stabilizedCount, gameCompleted });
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
