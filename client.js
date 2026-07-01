// Game state
let gameState = {
    energy: 100,
    score: 0,
    nodes: [],
    gameActive: false,
    gameCompleted: false,
    nodeSpawnInterval: 2000,
    lastSpawnTime: 0,
    consecutiveStabilizations: 0,
    multiplier: 1,
    gameStartTime: 0,
    gameDuration: 120000, // 2 minutes in milliseconds
    achievements: {
        'Stabilized 10 Nodes': { count: 0, unlocked: false },
        'High Score: 100': { count: 0, unlocked: false },
        'Stabilized 5 Nodes': { count: 0, unlocked: false },
        'High Score: 50': { count: 0, unlocked: false },
        'Completed Game Without Destabilized Nodes': { count: 0, unlocked: false }
    },
    lastPlayTime: null,
    cooldownPeriod: 86400000 // 24 hours in milliseconds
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
const connectWalletButton = document.getElementById('connect-wallet-button');
const transactionHistory = document.getElementById('transaction-history');
const gameCompletionModal = document.getElementById('game-completion-modal');
const claimButton = document.getElementById('claim-button');
const rodAddressInput = document.getElementById('rod-address-input');
const timerDisplay = document.getElementById('timer-display');
const multiplierDisplay = document.getElementById('multiplier-value');
const energyBar = document.getElementById('energy-bar');
const timerBar = document.getElementById('timer-bar');
const feedbackContainer = document.getElementById('feedback-container');

// Initialize game
function initGame() {
    updateUI();
    startButton.addEventListener('click', startGame);
    claimButton.addEventListener('click', claimRewards);
    checkCooldown();
}

// Check if player is in cooldown period
function checkCooldown() {
    const lastPlayTime = localStorage.getItem('lastPlayTime');
    if (lastPlayTime) {
        const timeSinceLastPlay = Date.now() - parseInt(lastPlayTime);
        if (timeSinceLastPlay < gameState.cooldownPeriod) {
            const remainingTime = gameState.cooldownPeriod - timeSinceLastPlay;
            const hours = Math.floor(remainingTime / 3600000);
            const minutes = Math.floor((remainingTime % 3600000) / 60000);
            const seconds = Math.floor((remainingTime % 60000) / 1000);
            
            startButton.disabled = true;
            startButton.textContent = `Cooldown: ${hours}h ${minutes}m ${seconds}s`;
            
            // Update cooldown timer every second
            const cooldownInterval = setInterval(() => {
                const remainingTime = gameState.cooldownPeriod - (Date.now() - parseInt(lastPlayTime));
                if (remainingTime <= 0) {
                    clearInterval(cooldownInterval);
                    startButton.disabled = false;
                    startButton.textContent = 'Start Game';
                } else {
                    const hours = Math.floor(remainingTime / 3600000);
                    const minutes = Math.floor((remainingTime % 3600000) / 60000);
                    const seconds = Math.floor((remainingTime % 60000) / 1000);
                    startButton.textContent = `Cooldown: ${hours}h ${minutes}m ${seconds}s`;
                }
            }, 1000);
        }
    }
}

// Start game
function startGame() {
    if (gameState.gameActive || gameState.gameCompleted) return;
    
    // Check cooldown again before starting
    const lastPlayTime = localStorage.getItem('lastPlayTime');
    if (lastPlayTime) {
        const timeSinceLastPlay = Date.now() - parseInt(lastPlayTime);
        if (timeSinceLastPlay < gameState.cooldownPeriod) {
            addTransaction('Game', 'You must wait before playing again');
            return;
        }
    }
    
    gameState.gameActive = true;
    gameState.gameCompleted = false;
    gameState.energy = 100;
    gameState.score = 0;
    gameState.nodes = [];
    gameState.lastSpawnTime = Date.now();
    gameState.gameStartTime = Date.now();
    gameState.consecutiveStabilizations = 0;
    gameState.multiplier = 1;
    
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
    const elapsedTime = now - gameState.gameStartTime;
    
    // Check if game time has expired
    if (elapsedTime >= gameState.gameDuration) {
        endGame();
        return;
    }
    
    // Update timer display
    const remainingTime = Math.max(0, gameState.gameDuration - elapsedTime);
    const seconds = Math.floor(remainingTime / 1000);
    timerDisplay.textContent = `Time: ${seconds}s`;
    
    // Update timer bar
    if (timerBar) {
        const timerPercent = (remainingTime / gameState.gameDuration) * 100;
        timerBar.style.width = `${timerPercent}%`;
        
        // Change timer bar color based on time remaining
        if (seconds < 30) {
            timerBar.style.background = 'linear-gradient(90deg, #ff4a4a 0%, #ff6a6a 100%)';
        } else if (seconds < 60) {
            timerBar.style.background = 'linear-gradient(90deg, #ffaa00 0%, #ffcc00 100%)';
        } else {
            timerBar.style.background = 'linear-gradient(90deg, #4aff4a 0%, #6aff6a 100%)';
        }
    }
    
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
        gameState.nodes[nodeIndex].element.classList.add('click-animation');
        gameState.consecutiveStabilizations++;
        
        // Update multiplier based on consecutive stabilizations
        if (gameState.consecutiveStabilizations % 5 === 0) {
            gameState.multiplier = Math.min(5, gameState.multiplier + 1);
        }
        
        const scoreIncrement = SCORE_INCREMENT * gameState.multiplier;
        gameState.score += scoreIncrement;
        
        updateUI();
        
        // Show visual feedback for stabilization
        showFeedback('Node Stabilized!', 'success');
        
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
                addTransaction('Error', `Blockchain update failed: ${error.message}`);
            }
        }
        
        // Check for achievements
        checkAchievements();
        
        // Check for game completion
        checkGameCompletion();
    } else {
        // Show feedback for insufficient energy
        showFeedback('Not enough energy!', 'error', {position: 'top-right', duration: 3000});
        addTransaction('Warning', 'Not enough energy to stabilize node');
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
            gameState.consecutiveStabilizations = 0;
            gameState.multiplier = 1;
            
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
    multiplierDisplay.textContent = `Multiplier: x${gameState.multiplier}`;
    
    // Update energy bar
    if (energyBar) {
        const energyPercent = (gameState.energy / 100) * 100;
        energyBar.style.width = `${energyPercent}%`;
        
        // Change energy bar color based on energy level
        if (gameState.energy < 30) {
            energyBar.style.background = 'linear-gradient(90deg, #ff4a4a 0%, #ff6a6a 100%)';
        } else if (gameState.energy < 60) {
            energyBar.style.background = 'linear-gradient(90deg, #ffaa00 0%, #ffcc00 100%)';
        } else {
            energyBar.style.background = 'linear-gradient(90deg, #4a4aff 0%, #6a6aff 100%)';
        }
    }
    
    // Add visual feedback for energy changes
    if (gameState.energy < 50) {
        energyValue.style.color = '#ff4a4a';
        energyValue.style.textShadow = '0 0 10px rgba(255, 74, 74, 0.8)';
    } else {
        energyValue.style.color = '';
        energyValue.style.textShadow = '';
    }
    
    // Add visual feedback for score changes
    if (gameState.score > 0) {
        scoreValue.style.color = '#4aff4a';
        scoreValue.style.textShadow = '0 0 10px rgba(74, 255, 74, 0.8)';
        setTimeout(() => {
            scoreValue.style.color = '';
            scoreValue.style.textShadow = '';
        }, 1000);
    }
}

// Check for game completion
function checkGameCompletion() {
    const stabilizedNodes = gameState.nodes.filter(node => node.stabilized).length;
    
    if (stabilizedNodes >= 10 || gameState.score >= 100) {
        endGame();
    }
}

// End game
function endGame() {
    gameState.gameActive = false;
    gameState.gameCompleted = true;
    
    // Save last play time to localStorage
    localStorage.setItem('lastPlayTime', Date.now().toString());
    
    // Show game completion modal
    gameCompletionModal.style.display = 'block';
    
    // Update UI
    startButton.textContent = 'Game Completed';
    startButton.disabled = true;
    
    // Add transaction
    addTransaction('Game', 'Game completed successfully');
}

// Claim rewards
async function claimRewards() {
    const rodAddress = rodAddressInput.value.trim();
    
    if (!rodAddress) {
        addTransaction('Error', 'Please enter a valid ROD address');
        return;
    }
    
    if (!window.rod) {
        addTransaction('Error', 'ROD wallet extension not detected');
        return;
    }
    
    try {
        // Show loading state
        claimButton.textContent = 'Claiming...';
        claimButton.disabled = true;
        
        // Calculate reward amount based on score and achievements
        let rewardAmount = gameState.score / 10;
        
        // Add achievement bonuses
        if (gameState.achievements['Stabilized 5 Nodes'].unlocked) {
            rewardAmount += REWARD_AMOUNTS['Stabilized 5 Nodes'];
        }
        if (gameState.achievements['High Score: 50'].unlocked) {
            rewardAmount += REWARD_AMOUNTS['High Score: 50'];
        }
        if (gameState.achievements['Completed Game Without Destabilized Nodes'].unlocked) {
            rewardAmount += REWARD_AMOUNTS['Completed Game Without Destabilized Nodes'];
        }
        
        // Call server faucet endpoint
        const response = await fetch('http://localhost:3000/api/faucet', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                address: rodAddress,
                score: rewardAmount
            })
        });
        
        const data = await response.json();
        
        if (data.success) {
            addTransaction('Success', `Claimed ${rewardAmount} ROD to ${rodAddress}`);
            addTransaction('Transaction', `Transaction ID: ${data.txid}`);
            
            // Hide modal after successful claim
            gameCompletionModal.style.display = 'none';
        } else {
            addTransaction('Error', `Failed to claim rewards: ${data.error}`);
        }
    } catch (error) {
        addTransaction('Error', `Error claiming rewards: ${error.message}`);
    } finally {
        // Reset button state
        claimButton.textContent = 'Claim Rewards';
        claimButton.disabled = false;
    }
}

// Check for milestones
function checkMilestones() {
    // Check for stabilized 5 nodes
    const stabilizedNodes = gameState.nodes.filter(node => node.stabilized).length;
    if (stabilizedNodes >= 5 && !gameState.achievements['Stabilized 5 Nodes'].unlocked) {
        gameState.achievements['Stabilized 5 Nodes'].unlocked = true;
        addTransaction('Achievement', 'Milestone achieved: Stabilized 5 Nodes');
        if (window.rod) {
            sendReward('Stabilized 5 Nodes');
        }
    }
    
    // Check for high score of 50
    if (gameState.score >= 50 && !gameState.achievements['High Score: 50'].unlocked) {
        gameState.achievements['High Score: 50'].unlocked = true;
        addTransaction('Achievement', 'Milestone achieved: High Score: 50');
        if (window.rod) {
            sendReward('High Score: 50');
        }
    }
    
    // Check for completed game without destabilized nodes
    if (gameState.nodes.every(node => node.stabilized) && gameState.nodes.length > 0 && !gameState.achievements['Completed Game Without Destabilized Nodes'].unlocked) {
        gameState.achievements['Completed Game Without Destabilized Nodes'].unlocked = true;
        addTransaction('Achievement', 'Milestone achieved: Completed Game Without Destabilized Nodes');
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
            switch (milestone) {
                case 'Stabilized 5 Nodes':
                    rewardAmount = REWARD_AMOUNTS['Stabilized 5 Nodes'];
                    break;
                case 'High Score: 50':
                    rewardAmount = REWARD_AMOUNTS['High Score: 50'];
                    break;
                case 'Completed Game Without Destabilized Nodes':
                    rewardAmount = REWARD_AMOUNTS['Completed Game Without Destabilized Nodes'];
                    break;
                default:
                    rewardAmount = 0;
            }
            await sendTransaction(accounts[0], rewardAmount);
            addTransaction('Reward', `Reward sent for ${milestone}: ${rewardAmount} ROD`);
        }
    } catch (error) {
        addTransaction('Error', `Error sending reward: ${error.message}`);
    }
}

// Wallet connection
function initWallet() {
    connectWalletButton.addEventListener('click', connectWallet);
}

// Connect wallet
async function connectWallet() {
    try {
        if (!window.rod) {
            addTransaction('Error', 'ROD wallet extension not detected');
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
            addTransaction('Wallet', `Wallet connected: ${accounts[0]}`);
        } else {
            // Reset button if no accounts found
            connectWalletButton.textContent = 'Connect Wallet';
            connectWalletButton.disabled = false;
            addTransaction('Wallet', 'No accounts found in the wallet');
        }
    } catch (error) {
        // Reset button on error
        connectWalletButton.textContent = 'Connect Wallet';
        connectWalletButton.disabled = false;
        addTransaction('Error', `Error connecting wallet: ${error.message}`);
    }
}

// Show feedback messages
function showFeedback(message, type = 'success', options = {}) {
    const feedback = document.createElement('div');
    feedback.className = `feedback-message ${type}`;
    feedback.textContent = message;
    
    // Set position based on options
    const position = options.position || 'top-center';
    if (position === 'top-right') {
        feedback.style.right = '20px';
        feedback.style.left = 'auto';
    } else if (position === 'top-left') {
        feedback.style.left = '20px';
        feedback.style.right = 'auto';
    } else {
        feedback.style.left = '50%';
        feedback.style.transform = 'translateX(-50%)';
    }
    
    feedbackContainer.appendChild(feedback);
    
    // Remove after duration
    const duration = options.duration || 3000;
    setTimeout(() => {
        feedback.style.opacity = '0';
        feedback.style.transform = 'translateY(-20px)';
        setTimeout(() => {
            if (feedback.parentNode) {
                feedback.parentNode.removeChild(feedback);
            }
        }, 300);
    }, duration);
}

// Add transaction to history
function addTransaction(type, message, walletAddress = null, txHash = null) {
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

// Initialize game and wallet when DOM is loaded
window.addEventListener('DOMContentLoaded', () => {
    initGame();
    initWallet();
});