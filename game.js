// Game state
let gameState = {
    energy: 100,
    score: 0,
    nodes: [],
    gameActive: false,
    nodeSpawnInterval: 2000,
    lastSpawnTime: 0,
    achievements: {
        'Stabilized 10 Nodes': { count: 0, unlocked: false },
        'High Score: 100': { count: 0, unlocked: false },
        'Stabilized 5 Nodes': { count: 0, unlocked: false },
        'High Score: 50': { count: 0, unlocked: false },
        'Completed Game Without Destabilized Nodes': { count: 0, unlocked: false }
    }
};

// Constants
const NODE_TIMER = 5;
const ENERGY_COST = 10;
const SCORE_INCREMENT = 10;
const REWARD_AMOUNTS = {
    'Stabilized 5 Nodes': 10,
    'High Score: 50': 20,
    'Completed Game Without Destabilized Nodes': 30
};

// DOM elements
const energyValue = document.getElementById('energy-value');
const scoreValue = document.getElementById('score-value');
const startButton = document.getElementById('start-button');
const quantumUniverse = document.querySelector('.quantum-universe');

// Initialize game
function initGame() {
    updateUI();
    startButton.addEventListener('click', startGame);
}

// Start game
function startGame() {
    if (gameState.gameActive) return;
    
    gameState.gameActive = true;
    gameState.energy = 100;
    gameState.score = 0;
    gameState.nodes = [];
    gameState.lastSpawnTime = Date.now();
    
    startButton.textContent = 'Game Active';
    startButton.disabled = true;
    
    quantumUniverse.innerHTML = '';
    
    updateUI();
    gameLoop();
}

// Game loop
function gameLoop() {
    if (!gameState.gameActive) return;
    
    const now = Date.now();
    
    // Spawn new nodes
    if (now - gameState.lastSpawnTime > gameState.nodeSpawnInterval) {
        spawnNode();
        gameState.lastSpawnTime = now;
    }
    
    // Update nodes
    updateNodes();
    
    // Continue game loop
    requestAnimationFrame(gameLoop);
}

// Spawn a new quantum node
function spawnNode() {
    const node = {
        id: Date.now(),
        x: Math.random() * (quantumUniverse.clientWidth - 30),
        y: Math.random() * (quantumUniverse.clientHeight - 30),
        timer: 5,
        stabilized: false,
        element: null
    };
    
    // Create node element
    const nodeElement = document.createElement('div');
    nodeElement.className = 'quantum-node';
    nodeElement.textContent = node.timer;
    nodeElement.style.left = `${node.x}px`;
    nodeElement.style.top = `${node.y}px`;
    
    // Add click event
    nodeElement.addEventListener('click', () => stabilizeNode(node.id));
    
    quantumUniverse.appendChild(nodeElement);
    node.element = nodeElement;
    
    gameState.nodes.push(node);
}

// Stabilize a node
async function stabilizeNode(nodeId) {
    const nodeIndex = gameState.nodes.findIndex(n => n.id === nodeId);
    if (nodeIndex === -1 || gameState.nodes[nodeIndex].stabilized) return;

    if (gameState.energy >= 10) {
        gameState.energy -= 10;
        gameState.nodes[nodeIndex].stabilized = true;
        gameState.nodes[nodeIndex].element.classList.add('stabilized');
        gameState.score += 10;

        updateUI();

        // Update score on blockchain if wallet is connected
        if (window.rod) {
            try {
                const accounts = await window.rod.request({ method: 'eth_accounts' });
                if (accounts.length > 0) {
                    const transactionDetails = {
                        to: accounts[0],
                        value: gameState.score,
                        gas: '21000'
                    };
                    await sendTransaction(transactionDetails);
                }
            } catch (error) {
                console.error(`Error updating score on blockchain: ${error.message}`);
            }
        }

        // Check for achievements
        checkAchievements();
    }
}

// Update nodes
function updateNodes() {
    const now = Date.now();

    gameState.nodes.forEach((node, index) => {
        if (node.stabilized) return;

        // Update timer
        const elapsed = now - node.id;
        const remainingTime = Math.max(0, 5 - Math.floor(elapsed / 1000));

        if (remainingTime === 0) {
            // Node destabilized
            node.element.classList.add('destabilized');
            node.element.textContent = 'X';

            // Remove node after animation
            setTimeout(() => {
                quantumUniverse.removeChild(node.element);
                gameState.nodes.splice(index, 1);
            }, 500);
        } else {
            node.element.textContent = remainingTime;
        }
    });

        // Check for milestones
        checkMilestones();
}

// Update UI
function updateUI() {
    energyValue.textContent = gameState.energy;
    scoreValue.textContent = gameState.score;
}

// Initialize game when DOM is loaded
window.addEventListener('DOMContentLoaded', initGame);

// Check for milestones
function checkMilestones() {
    // Check for stabilized 5 nodes
    const stabilizedNodes = gameState.nodes.filter(node => node.stabilized).length;
    if (stabilizedNodes >= 5 && !gameState.achievements['Stabilized 5 Nodes'].unlocked) {
        gameState.achievements['Stabilized 5 Nodes'].unlocked = true;
        addTransaction('Milestone achieved: Stabilized 5 Nodes');
        if (window.rod) {
            sendReward('Stabilized 5 Nodes');
        }
    }

    // Check for high score of 50
    if (gameState.score >= 50 && !gameState.achievements['High Score: 50'].unlocked) {
        gameState.achievements['High Score: 50'].unlocked = true;
        addTransaction('Milestone achieved: High Score: 50');
        if (window.rod) {
            sendReward('High Score: 50');
        }
    }

    // Check for completed game without destabilized nodes
    if (gameState.nodes.every(node => node.stabilized) && gameState.nodes.length > 0 && !gameState.achievements['Completed Game Without Destabilized Nodes'].unlocked) {
        gameState.achievements['Completed Game Without Destabilized Nodes'].unlocked = true;
        addTransaction('Milestone achieved: Completed Game Without Destabilized Nodes');
        if (window.rod) {
            sendReward('Completed Game Without Destabilized Nodes');
        }
    }
}

// Send reward to connected wallet
async function sendReward(milestone) {
    try {
        const accounts = await window.rod.request({ method: 'eth_accounts' });
        if (accounts.length > 0) {
            let rewardAmount;
            let rewardAmount;
            switch (milestone) {
                case 'Stabilized 5 Nodes':
                    rewardAmount = 10;
                    break;
                case 'High Score: 50':
                    rewardAmount = 20;
                    break;
                case 'Completed Game Without Destabilized Nodes':
                    rewardAmount = 30;
                    break;
                default:
                    rewardAmount = 0;
            }
            await sendTransaction(accounts[0], rewardAmount);
            addTransaction(`Reward sent for ${milestone}: ${rewardAmount} ROD`);
        }
    } catch (error) {
        addTransaction(`Error sending reward: ${error.message}`);
    }
}

// Wallet connection
const connectWalletButton = document.getElementById('connect-wallet-button');
const transactionHistory = document.getElementById('transaction-history');

// Add tooltips for ROD features
connectWalletButton.title = 'Connect your ROD wallet to enable blockchain features';
transactionHistory.title = 'Displays all blockchain transactions and game events';

// Add event listeners for tooltips
connectWalletButton.addEventListener('mouseenter', () => {
    connectWalletButton.title = 'Connect your ROD wallet to enable blockchain features';
});

transactionHistory.addEventListener('mouseenter', () => {
    transactionHistory.title = 'Displays all blockchain transactions and game events';
});

// Initialize wallet connection
function initWallet() {
    connectWalletButton.addEventListener('click', connectWallet);
}

// Connect wallet
async function connectWallet() {
    try {
        if (!window.rod) {
            addTransaction('ROD wallet extension not detected');
            return;
        }
        
        // Show loading state
        connectWalletButton.textContent = 'Connecting...';
        connectWalletButton.disabled = true;
        
        const accounts = await window.rod.request({ method: 'eth_requestAccounts' });
        if (accounts.length > 0) {
            // Show success state
            connectWalletButton.textContent = 'Wallet Connected';
            connectWalletButton.disabled = true;
            addTransaction(`Wallet connected: ${accounts[0]}`);
        } else {
            // Reset button if no accounts found
            connectWalletButton.textContent = 'Connect Wallet';
            connectWalletButton.disabled = false;
            addTransaction('No accounts found in the wallet');
        }
    } catch (error) {
        // Reset button on error
        connectWalletButton.textContent = 'Connect Wallet';
        connectWalletButton.disabled = false;
        addTransaction(`Error connecting wallet: ${error.message}`);
    }
}

// Add transaction to history
function addTransactionToHistory(type, message, walletAddress = null, txHash = null) {
    const timestamp = new Date().toLocaleString();
    const truncatedAddress = walletAddress ? `${walletAddress.substring(0, 6)}...${walletAddress.substring(walletAddress.length - 4)}` : '';
    const truncatedTxHash = txHash ? `${txHash.substring(0, 6)}...${txHash.substring(txHash.length - 4)}` : '';
    
    const transactionElement = document.createElement('div');
    transactionElement.className = 'transaction-entry';
    transactionElement.innerHTML = `
        <div class="transaction-type">${type}</div>
        <div class="transaction-timestamp">${timestamp}</div>
        <div class="transaction-message">${message}</div>
        ${truncatedAddress ? `<div class="transaction-address">Address: ${truncatedAddress}</div>` : ''}
        ${truncatedTxHash ? `<div class="transaction-hash">Transaction: ${truncatedTxHash}</div>` : ''}
    `;
    
    transactionHistory.appendChild(transactionElement);
    
    // Scroll to the bottom of the transaction history
    transactionHistory.scrollTop = transactionHistory.scrollHeight;
}

// Update transaction history with score and achievements
function updateTransactionHistory() {
    transactionHistory.innerHTML = '';

    // Add score updates
    const scoreTransactions = gameState.nodes.filter(node => node.stabilized)
        .map(node => `Score updated: ${gameState.score}`);

    // Add achievement unlocks
    const achievementTransactions = Object.entries(gameState.achievements)
        .filter(([_, data]) => data.unlocked)
        .map(([achievement]) => `Achievement unlocked: ${achievement}`);

    // Add milestone achievements
    const milestoneTransactions = Object.entries(gameState.achievements)
        .filter(([_, data]) => data.unlocked && achievement.includes('Milestone'))
        .map(([achievement]) => `Milestone achieved: ${achievement}`);

    // Combine and display transactions
    const allTransactions = [...scoreTransactions, ...achievementTransactions, ...milestoneTransactions];
    allTransactions.forEach(message => addTransaction(message));

    // Scroll to the bottom of the transaction history
    transactionHistory.scrollTop = transactionHistory.scrollHeight;
}

// Initialize game and wallet when DOM is loaded
window.addEventListener('DOMContentLoaded', () => {
    initGame();
    initWallet();
});