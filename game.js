// Game state
let gameState = {
    energy: 100,
    score: 0,
    nodes: [],
    gameActive: false,
    nodeSpawnInterval: 2000,
    lastSpawnTime: 0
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
function stabilizeNode(nodeId) {
    const nodeIndex = gameState.nodes.findIndex(n => n.id === nodeId);
    if (nodeIndex === -1 || gameState.nodes[nodeIndex].stabilized) return;
    
    if (gameState.energy >= 10) {
        gameState.energy -= 10;
        gameState.nodes[nodeIndex].stabilized = true;
        gameState.nodes[nodeIndex].element.classList.add('stabilized');
        gameState.score += 10;
        
        updateUI();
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
}

// Update UI
function updateUI() {
    energyValue.textContent = gameState.energy;
    scoreValue.textContent = gameState.score;
}

// Initialize game when DOM is loaded
window.addEventListener('DOMContentLoaded', initGame);