// Firebase del proyecto arroyo-poli (Spark), usado por Arroyo-Poli Multiplayer.

const firebaseConfig = {
    // 🔥 Obtén estos valores desde la consola de Firebase
    // https://console.firebase.google.com/
    apiKey: "AIzaSyC7r9-q95YAqYd_oLXpLW056X9zNQ8bHjQ",
    authDomain: "arroyo-poli.firebaseapp.com", 
    databaseURL: "https://arroyo-poli-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: "arroyo-poli",
    storageBucket: "arroyo-poli.firebasestorage.app",
    messagingSenderId: "733561057233",
    appId: "1:733561057233:web:0cc0fc513e74eb47a37af0"
};

// TURN opcional para WebRTC (voz/vídeo tras NAT simétrica/CGNAT).
// Descomenta y pon TU servidor/proveedor TURN; usa credenciales
// efímeras si tu proveedor las ofrece y no subas secretos al repo:
// window.ARROYO_POLI_TURN_SERVERS = [
//     { urls: 'turn:TU-SERVIDOR:3478', username: 'USUARIO', credential: 'CLAVE' }
// ];

// Inicializar Firebase
firebase.initializeApp(firebaseConfig);

// Obtener referencia a la base de datos
const database = firebase.database();

// Auth anónimo (opcional): si está activado en la consola de Firebase,
// cada jugador queda atado a su auth.uid; si no está activado, el juego
// sigue como antes con id aleatorio. Ver FIREBASE-AUTH.md.
window.firebaseAuthUid = null;
window.authAnonimaPromise = (async () => {
    try {
        if (!firebase.auth) return null;
        const cred = await firebase.auth().signInAnonymously();
        window.firebaseAuthUid = cred && cred.user ? cred.user.uid : null;
        return window.firebaseAuthUid;
    } catch (e) {
        console.warn('Auth anónimo no disponible (¿activado en consola?):', e && e.code);
        return null;
    }
})();
if (firebase.auth) {
    firebase.auth().onAuthStateChanged(user => {
        window.firebaseAuthUid = user ? user.uid : null;
    });
}

// Estados de conexión
let isFirebaseConnected = false;

// Monitor de conexión
database.ref('.info/connected').on('value', (snapshot) => {
    isFirebaseConnected = snapshot.val() === true;
    const status = isFirebaseConnected ? 
        '🟢 Conectado a Firebase Online' : 
        '🔴 Reconectando a Firebase...';
    
    if (window.updateConnectionStatus) {
        updateConnectionStatus(status);
    }
    
    console.log('🔥 Firebase:', status);
});

console.log('🔥 Firebase arroyo-poli configurado para Arroyo-Poli Multiplayer');