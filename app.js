import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";
import { getFirestore, collection, addDoc, query, orderBy, limit, onSnapshot, doc, setDoc, getDoc } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";

// --- Configuration ---
const firebaseConfig = {
    apiKey: "AIzaSyAVo1aMuksh_2noI0POHBJNotufxnatcD8",
    authDomain: "izitravel-32a8b.firebaseapp.com",
    projectId: "izitravel-32a8b",
    storageBucket: "izitravel-32a8b.firebasestorage.app",
    messagingSenderId: "630601243578",
    appId: "1:630601243578:web:df58246d0cff71536c5b83",
    measurementId: "G-VMKYZ0QNJJ"
};

// --- Initialization ---
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// --- DOM Elements ---
const authOverlay = document.getElementById('auth-overlay');
const mainApp = document.getElementById('main-app');
const authForm = document.getElementById('auth-form');
const usernameInput = document.getElementById('username-input');
const passwordInput = document.getElementById('password-input');
const authError = document.getElementById('auth-error');
const currentUsernameDisplay = document.getElementById('current-username');
const logoutBtn = document.getElementById('logout-btn');

const gameArea = document.getElementById('game-area');
const textIdle = document.getElementById('text-idle');
const textWaiting = document.getElementById('text-waiting');
const textGo = document.getElementById('text-go');
const textResult = document.getElementById('text-result');
const textEarly = document.getElementById('text-early');
const reactionTimeDisplay = document.getElementById('reaction-time');
const rankFeedback = document.getElementById('rank-feedback');
const rankAnimation = document.getElementById('rank-animation');
const scoreList = document.getElementById('score-list');

// --- Global State ---
let currentUser = null;
let gameState = 'idle'; // idle, waiting, go, result, too-soon
let startTime = 0;
let endTime = 0;
let timerId = null;
let currentRank = -1; // -1 means unranked or unknown
let scoresMetadata = []; // Keep track of current leaderboard to calculate rank jumps

// --- Authentication ---
onAuthStateChanged(auth, (user) => {
    if (user) {
        // User is signed in
        currentUser = user;
        currentUsernameDisplay.textContent = user.displayName || 'Jugador';
        authOverlay.classList.add('hidden');
        mainApp.classList.remove('hidden');
        listenToLeaderboard(); // Start listening to scores
    } else {
        // User is signed out
        currentUser = null;
        authOverlay.classList.remove('hidden');
        mainApp.classList.add('hidden');
    }
});

authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    const fakeEmail = `${username.toLowerCase()}@react.game`;

    authError.textContent = 'Procesando...';
    authError.style.color = '#94a3b8'; // Neutral color for processing

    try {
        // 1. Intentar Login primero
        await signInWithEmailAndPassword(auth, fakeEmail, password);
        // Si tiene éxito, onAuthStateChanged manejará el resto
    } catch (loginError) {
        console.log("Login falló, intentando registro...", loginError.code);

        // 2. Si el Login falla (por cualquier razón: usuario no existe, contraseña mal, etc.)
        // Intentamos Registrar al usuario con las mismas credenciales
        try {
            const userCredential = await createUserWithEmailAndPassword(auth, fakeEmail, password);

            // Registro exitoso - actualizamos el nombre visual
            await updateProfile(userCredential.user, {
                displayName: username
            });

            // Si llegamos aquí, onAuthStateChanged se disparará

        } catch (regError) {
            console.error("Registro falló:", regError.code);
            authError.style.color = '#ef4444'; // Error color

            // 3. Analizar por qué falló el registro
            if (regError.code === 'auth/email-already-in-use') {
                // Si falla porque el email ya existe, significa que el usuario SÍ existía
                // y el fallo original del Login fue contraseña incorrecta.
                authError.textContent = 'El usuario ya existe y la contraseña es incorrecta.';
            } else if (regError.code === 'auth/weak-password') {
                authError.textContent = 'La contraseña debe tener al menos 6 caracteres.';
            } else {
                authError.textContent = 'Error: ' + regError.message;
            }
        }
    }
});

logoutBtn.addEventListener('click', () => {
    signOut(auth);
});

// --- Game Logic ---
function resetGame() {
    gameState = 'idle';
    updateVisualState('idle');
}

function startGame() {
    if (gameState === 'waiting' || gameState === 'go') return;

    gameState = 'waiting';
    updateVisualState('waiting');

    const randomDelay = Math.floor(Math.random() * 3000) + 2000; // 2-5s

    timerId = setTimeout(() => {
        if (gameState !== 'waiting') return;
        setGoState();
    }, randomDelay);
}

function setGoState() {
    gameState = 'go';
    updateVisualState('go');
    startTime = performance.now();
}

function handleClick() {
    if (gameState === 'idle' || gameState === 'result') {
        startGame();
    } else if (gameState === 'waiting') {
        // Too soon
        clearTimeout(timerId);
        gameState = 'too-soon';
        updateVisualState('early');
        setTimeout(resetGame, 1000);
    } else if (gameState === 'go') {
        endTime = performance.now();
        const timeDiff = Math.floor(endTime - startTime);
        handleResult(timeDiff);
    }
}

async function handleResult(time) {
    gameState = 'result';
    reactionTimeDisplay.textContent = time;
    rankFeedback.textContent = 'Guardando...';
    updateVisualState('result');

    // Auto Save
    if (currentUser) {
        try {
            await saveScore(time);
        } catch (e) {
            console.error("Error saving score:", e);
            rankFeedback.textContent = 'Error al guardar.';
        }
    }
}

function updateVisualState(state) {
    // Hide all text containers
    textIdle.classList.add('hidden');
    textWaiting.classList.add('hidden');
    textGo.classList.add('hidden');
    textResult.classList.add('hidden');
    textEarly.classList.add('hidden');

    // Reset container classes
    gameArea.className = '';

    if (state === 'idle') {
        gameArea.classList.add('state-idle');
        textIdle.classList.remove('hidden');
    } else if (state === 'waiting') {
        gameArea.classList.add('state-waiting');
        textWaiting.classList.remove('hidden');
    } else if (state === 'go') {
        gameArea.classList.add('state-go');
        textGo.classList.remove('hidden');
    } else if (state === 'result') {
        gameArea.classList.add('state-result');
        textResult.classList.remove('hidden');
    } else if (state === 'early') {
        gameArea.classList.add('state-waiting'); // Re-use red bg
        textEarly.classList.remove('hidden');
    }
}

// --- Firestore Leaderboard ---
// We will store all scores in a 'scores' collection. 
// Ideally we should update a document per user with their 'bestTime'.
// Structure: users/{uid} -> { username: string, bestTime: number, timestamp: serverTimestamp }

async function saveScore(time) {
    const userRef = doc(db, "reflex_users", currentUser.uid);
    const userSnap = await getDoc(userRef);

    let previousBest = Infinity;
    if (userSnap.exists()) {
        previousBest = userSnap.data().bestTime || Infinity;
    }

    // Only update if better score (lower is better)
    if (time < previousBest) {
        await setDoc(userRef, {
            username: currentUser.displayName,
            bestTime: time,
            updatedAt: Date.now()
        });

        // Calculate Rank Jump logic will be handled by the listener update
        // But we can check if this was a Personal Best
        rankFeedback.textContent = '¡Nuevo Récord Personal!';
    } else {
        rankFeedback.textContent = `Tu mejor: ${previousBest} ms`;
    }
}

function listenToLeaderboard() {
    // Query top 50 scores ordered by bestTime ascending
    const q = query(collection(db, "reflex_users"), orderBy("bestTime", "asc"), limit(50));

    onSnapshot(q, (snapshot) => {
        const scores = [];
        snapshot.forEach((doc) => {
            scores.push({ id: doc.id, ...doc.data() });
        });

        // Find my previous rank from metadata logic if we want strictly "jumped rank" animation
        // For simplicity, we calculate current rank
        const myIndex = scores.findIndex(s => s.id === currentUser.uid);
        const myNewRank = myIndex !== -1 ? myIndex + 1 : -1;

        // Check for Rank Up Animation
        // Valid only if we had a rank before, and the new rank is better (lower number)
        if (currentRank !== -1 && myNewRank !== -1 && myNewRank < currentRank) {
            triggerRankAnimation();
        }

        currentRank = myNewRank;
        renderLeaderboard(scores);
    });
}

function renderLeaderboard(scores) {
    scoreList.innerHTML = '';

    if (scores.length === 0) {
        scoreList.innerHTML = '<li class="loading-scores">Sin puntuaciones aún</li>';
        return;
    }

    scores.forEach((s, index) => {
        const li = document.createElement('li');
        li.className = 'score-item';
        if (currentUser && s.id === currentUser.uid) {
            li.classList.add('is-me');
        }

        li.innerHTML = `
            <div class="rank-idx">${index + 1}</div>
            <div class="player-name">${s.username}</div>
            <div class="player-time">${s.bestTime} ms</div>
        `;
        scoreList.appendChild(li);
    });
}

function triggerRankAnimation() {
    // Only trigger if we are in the result view or idle view to not distract?
    // User requested "animacion si avanzas de puesto"
    // We show it overlays on the game area

    rankAnimation.classList.remove('hidden');
    // Animation is defined in CSS (zoomUp 1.5s)
    // Hide it again after animation ends
    setTimeout(() => {
        rankAnimation.classList.add('hidden');
    }, 1500);
}

// Init Event Listeners
gameArea.addEventListener('mousedown', handleClick);
gameArea.addEventListener('touchstart', (e) => {
    e.preventDefault(); // Prevent ghost clicks
    handleClick();
});

// Prevent spacebar scrolling and use it for play
window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !authOverlay.classList.contains('hidden')) return; // Allow typing in auth
    if (e.code === 'Space') {
        e.preventDefault();
        handleClick();
    }
});
