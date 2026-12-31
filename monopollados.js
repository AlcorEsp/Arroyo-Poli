// Variables globales del juego (cargadas desde theme-config.js si está disponible)
var THEME = window.GAME_THEME || {};

// Escapa texto de usuario antes de interpolarlo en innerHTML (anti-XSS)
function escapeHtml(valor) {
    return String(valor === null || valor === undefined ? '' : valor)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
var currentPlayer = 1;
var gameState = 'setup';
var turnPhase = 'roll';
var lastRoll = 0;
var selectedPlayerCount = 3;
var players = [];
var playerAvatars = THEME.playerAvatars || ['🏋️', '📱', '🚗', '💰', '🧠', '🎯'];
var defaultNames = THEME.defaultNames || ['Alpha Macho', 'Influencer Pro', 'Coach Nómada', 'Crypto Guru', 'Mindset Master', 'Success Hunter'];

// Variables globales para carta pendiente
var cartaPendiente = null;
var tipoCartaPendiente = null;
var jugadorCartaPendiente = null;

// Variables globales para selección de objetos
var seleccionPendiente = null;
var tipoSeleccion = null; // 'perder-propiedad', 'robar-propiedad', 'perder-carta', 'robar-carta'
var jugadorObjetivo = null; // Para acciones sobre otros jugadores
var callbackSeleccion = null; // Función a ejecutar tras la selección

// Variables para control de dobles
var doblesConsecutivos = 0;
var debeSeguitTirando = false;

// Variables para nuevas funciones del Monopoly completo
var subastaActiva = false;
var propiedadEnSubasta = null;
var jugadoresSubasta = [];
var pujadorActual = 0;
var pujaActual = 0;
// La subasta NO debe secuestrar currentPlayer: se guarda quién cayó en la
// casilla (para finalizar su turno) y a quién le toca pujar.
var subastaJugadorTurno = null;
var turnoSubastaActual = null;

// Variables para intercambio/comercio
// ofertaIntercambio: {id, de, para, ofrece:{propiedades,dinero,cartas},
//   pide:{propiedades,dinero,cartas}, estado, version, creadaEn, expiraEn, motivo}
// Solo hay una oferta a la vez y quien la propone queda en pausa hasta que
// el otro acepta/rechaza, la cancela o caduca (90 s en multijugador). Así
// nadie más escribe estado mientras tanto y no se duplican ni pierden bienes.
var intercambioActivo = false;
var jugadorIntercambio1 = null;
var jugadorIntercambio2 = null;
var ofertaIntercambio = null;
var intercambioDescartadoLocal = null; // "id:version" cerrado solo en este cliente
var borradorDestinoIntercambio = null;

// Control de turnos ajenos (cartas Concesión/Convenio):
// {controladorId, objetivoId, turnosRestantes, version, creadoEn}
// Durante el turno del objetivo decide el controlador en su cliente;
// el objetivo no puede actuar. Se consume un turno al terminar cada
// turno del objetivo (también si lo pierde por carta).
var controlTurnos = null;

// ¿Qué jugador soy en este cliente? En local (hotseat) el de turno;
// en multijugador lo dice multiplayer-firebase.js.
function idJugadorLocal() {
    if (typeof window.miIdJugadorEnPartidaMP === 'function') {
        return window.miIdJugadorEnPartidaMP();
    }
    return currentPlayer;
}
function esMultijugador() {
    return typeof window.miIdJugadorEnPartidaMP === 'function' &&
        window.miIdJugadorEnPartidaMP() !== null;
}
// Control vigente sobre un jugador cuyo turno está en curso ahora
function controlActivoPara(playerId) {
    return Boolean(controlTurnos && controlTurnos.objetivoId === playerId &&
        controlTurnos.turnosRestantes > 0 && currentPlayer === playerId);
}
// ¿Puedo actuar en este cliente en nombre de este jugador?
function esActorLocalDe(playerId) {
    if (!playerId) return false;
    if (typeof window.miIdJugadorEnPartidaMP === 'function') {
        var miId = window.miIdJugadorEnPartidaMP();
        if (miId === null) return playerId === currentPlayer;
        if (controlActivoPara(playerId)) {
            return controlTurnos.controladorId === miId;
        }
        return miId === playerId;
    }
    return playerId === currentPlayer;
}
function intercambioPendiente() {
    return Boolean(ofertaIntercambio && ofertaIntercambio.estado === 'pendiente');
}
// Quien propone no puede seguir jugando hasta que la oferta se resuelva
function accionBloqueadaPorIntercambio() {
    return intercambioPendiente() && ofertaIntercambio.de === currentPlayer;
}
function consumirTurnoControlado(playerId) {
    if (!controlTurnos || controlTurnos.objetivoId !== playerId) return;
    controlTurnos.turnosRestantes--;
    controlTurnos.version = (controlTurnos.version || 1) + 1;
    if (controlTurnos.turnosRestantes <= 0) {
        addLogEntry('🎮 Fin del control de turnos sobre ' +
            (players[playerId - 1] ? players[playerId - 1].name : 'jugador'));
        // Se deja la lápida (turnosRestantes 0, versión mayor) en vez de
        // null: así una foto obsoleta no resucita el control al sincronizar
        controlTurnos.turnosRestantes = 0;
    }
}

// Variables para cartas guardables
var cartasEspecialesGuardadas = {}; // {jugadorId: [cartas]}

// Variables para protecciones
var proteccionesActivas = {}; // {jugadorId: {tipo: 'negativas', cantidad: 2}}

// Variables para popup de renta
var rentaPendiente = null;
var impuestoPendienteTrasHipoteca = null;

// Variables para sistema de deudas
var deudasPendientes = {}; // {jugadorId: [{acreedor: jugadorId, cantidad: amount, concepto: string}]}
var contadorBancarrotas = {}; // {jugadorId: numero_de_bancarrotas}

// ===== SISTEMAS DE TEMÁTICA (CARGADOS DESDE theme-config.js) =====

// Sistema de Rangos
var rankSystem = THEME.rankSystem || {
    ranks: [
        {name: "Novato del Sistema", min: 0, max: 2, icon: "🐣", color: "#95a5a6"},
        {name: "Alpha en Construcción", min: 3, max: 5, icon: "🔨", color: "#3498db"},
        {name: "Influencer Certificado", min: 6, max: 8, icon: "📱", color: "#9b59b6"},
        {name: "Mentor Digital", min: 9, max: 12, icon: "🧠", color: "#e67e22"},
        {name: "Alpha Supremo", min: 13, max: 999, icon: "👑", color: "#f1c40f"}
    ]
};

// Sistema de Seguidores (Followers)
var followersSystem = THEME.followersSystem || {
    gainReasons: {
        digitalStation: 50,
        menteAlfaCard: 25,
        completeVuelta: 30,
        winRent: 10,
        buildMentoria: 20
    },
    spendOptions: {
        propertyDiscount: {cost: 100, discount: 0.1},
        rentProtection: {cost: 150, turns: 3},
        extraRoll: {cost: 200},
        skipTax: {cost: 120}
    }
};

// Sistema de Logros
var achievementsSystem = {
    achievements: THEME.achievements ? JSON.parse(JSON.stringify(THEME.achievements)) : [
        {
            id: "primer_millonario",
            name: "Primer Millonario",
            description: "Primer jugador en llegar a €3000",
            icon: "💰",
            reward: {type: "money", amount: 500},
            completed: false,
            playerId: null
        },
        {
            id: "monopolista_digital",
            name: "Monopolista Digital",
            description: "Poseer todas las estaciones digitales",
            icon: "📱",
            reward: {type: "followers", amount: 200},
            completed: false,
            playerId: null
        },
        {
            id: "superviviente",
            name: "Superviviente",
            description: "Sobrevivir 3 bancarrotas",
            icon: "💪",
            reward: {type: "protection", turns: 5},
            completed: false,
            playerId: null
        },
        {
            id: "mentor_supremo",
            name: "Mentor Supremo",
            description: "Construir 10 mentorías",
            icon: "🏗️",
            reward: {type: "money", amount: 1000},
            completed: false,
            playerId: null
        },
        {
            id: "alpha_velocidad",
            name: "Alpha Velocidad",
            description: "Comprar 5 propiedades en 10 turnos",
            icon: "⚡",
            reward: {type: "followers", amount: 150},
            completed: false,
            playerId: null
        },
        {
            id: "influencer_viral",
            name: "Influencer Viral",
            description: "Acumular 500 seguidores",
            icon: "🔥",
            reward: {type: "money", amount: 800},
            completed: false,
            playerId: null
        }
    ],
    playerProgress: {} // {playerId: {achievementId: progress}}
};

// Sistema de Sonidos LLADOS
var soundSystem = {
    enabled: true,
    sounds: {
        // Sonidos BUENOS (duración recomendada: 1-3 segundos)
        good: {
            gainMoney: null,           // Cuando ganas dinero
            buyProperty: null,         // Cuando compras propiedad
            buildMentoria: null,       // Cuando construyes mentoría
            menteAlfaCard: null,       // Cuando sacas carta Mente Alfa
            achievement: null,         // Cuando logras un achievement
            rankUp: null,              // Cuando subes de rango
            gainFollowers: null,       // Cuando ganas seguidores
            winGame: null              // Cuando ganas el juego
        },
        // Sonidos MALOS (duración recomendada: 1-2 segundos)
        bad: {
            loseMoney: null,           // Cuando pierdes dinero
            realidadCard: null,        // Cuando sacas carta Realidad del Sistema
            payRent: null,             // Cuando pagas alquiler
            goToJail: null,            // Cuando vas a la cárcel
            bankruptcy: null,          // Cuando entras en bancarrota
            loseProperty: null         // Cuando pierdes una propiedad
        },
        // Sonidos NEUTRALES (duración recomendada: 0.5-1 segundo)
        neutral: {
            rollDice: null,            // Cuando tiras dados
            nextPlayer: null,          // Cuando cambia de turno
            cardFlip: null             // Cuando volteas una carta
        }
    }
};

// Variables de estado para los nuevos sistemas
var playerFollowers = {}; // {playerId: cantidad_seguidores}
var playerAchievements = {}; // {playerId: [achievementIds_completados]}
var proteccionesEspeciales = {}; // {playerId: {tipo: 'rent', turns: 3}}



// Variables para límite de construcciones
var casasDisponibles = 32;
var hotelesDisponibles = 12;

// Variables para utilities especiales
var utilitiesOwned = {}; // Para calcular alquiler progresivo

// Variables para monopolio de zonas
var monopoliosActivos = {}; // {zona: jugadorId}

// IMPORTANTE: Los dados mueven al jugador por DESPLAZAMIENTO, no por posición absoluta
// Es decir, si tiras 7, avanzas 7 casillas en sentido horario desde donde estés
// El tablero tiene 40 casillas en total (0-39) dispuestas en sentido horario

// Datos del tablero y configuración del juego (desde theme-config.js)
var zoneData = THEME.zoneData || {
    freelance: { mentorCost: 50, mentorRent: 50, maxRent: 200 },
    gym: { mentorCost: 75, mentorRent: 75, maxRent: 300 },
    hustler: { mentorCost: 100, mentorRent: 100, maxRent: 400 },
    cafe: { mentorCost: 125, mentorRent: 125, maxRent: 500 },
    mentoring: { mentorCost: 150, mentorRent: 150, maxRent: 600 },
    mindset: { mentorCost: 175, mentorRent: 175, maxRent: 700 },
    cancelacion: { mentorCost: 200, mentorRent: 200, maxRent: 800 },
    nomada: { mentorCost: 225, mentorRent: 225, maxRent: 900 },
    finalboss: { mentorCost: 250, mentorRent: 250, maxRent: 1000 }
};

// Datos para las estaciones digitales
var digitalStationData = THEME.digitalStationData || {
    stations: ["TIKTOK VIRAL", "WIFI PREMIUM", "YOUTUBE MONETIZADO", "INSTAGRAM VERIFICADO"],
    baseRent: [25, 50, 100, 200] // Alquiler según cantidad de estaciones
};

var boardCells = THEME.boardCells ? JSON.parse(JSON.stringify(THEME.boardCells)) : [
    // Fila superior (0-10) - FREELANCE (marrón) + GYM (rojo)
    {name: "DESPERTAR DEL SISTEMA", type: "corner", class: "corner"},
    {name: "INFOPRODUCTO BÁSICO", type: "property", zone: "freelance", price: 100, class: "freelance", constructions: 0},
    {name: "MENTE ALFA", type: "card", class: "special"},
    {name: "COACHING POR ZOOM", type: "property", zone: "freelance", price: 120, class: "freelance", constructions: 0},
    {name: "IMPUESTO MOTIVACIONAL", type: "tax", amount: 200, class: "special"},
    {name: "TIKTOK VIRAL", type: "digital-station", price: 200, class: "digital-station"},
    {name: "GIMNASIO 24H", type: "property", zone: "gym", price: 140, class: "gym", constructions: 0},
    {name: "REALIDAD DEL SISTEMA", type: "card", class: "special"},
    {name: "CONSULTORÍA ESTÉTICA", type: "property", zone: "gym", price: 140, class: "gym", constructions: 0},
    {name: "SELFIE MOTIVACIONAL", type: "property", zone: "gym", price: 160, class: "gym", constructions: 0},
    {name: "OSCURIDAD MENTAL", type: "jail", class: "corner"},
    
    // Lado derecho (11-20) - HUSTLER (naranja) + CAFE (amarillo)
    {name: "DROPSHIPPING SUPLEMENTOS", type: "property", zone: "hustler", price: 180, class: "hustler", constructions: 0},
    {name: "WIFI PREMIUM", type: "digital-station", price: 200, class: "digital-station"},
    {name: "YOUTUBE SIN MONETIZAR", type: "property", zone: "hustler", price: 180, class: "hustler", constructions: 0},
    {name: "CRIPTOS PUMP&DUMP", type: "property", zone: "hustler", price: 200, class: "hustler", constructions: 0},
    {name: "COWORKING GRATUITO", type: "corner", class: "corner"},
    {name: "CAFÉ DE 5€", type: "property", zone: "cafe", price: 220, class: "cafe", constructions: 0},
    {name: "REALIDAD DEL SISTEMA", type: "card", class: "special"},
    {name: "COMER EN EL COCHE", type: "property", zone: "cafe", price: 220, class: "cafe", constructions: 0},
    {name: "CORTADO CON AVENA", type: "property", zone: "cafe", price: 240, class: "cafe", constructions: 0},
    {name: "MULTA HACIENDA", type: "tax", amount: 100, class: "special"},
    
    // Fila inferior (21-30) - MENTORING (verde) + MINDSET (azul claro)
    {name: "CURSO DESPIERTA", type: "property", zone: "mentoring", price: 260, class: "mentoring", constructions: 0},
    {name: "MENTE ALFA", type: "card", class: "special"},
    {name: "CURSO TIBURÓN", type: "property", zone: "mentoring", price: 260, class: "mentoring", constructions: 0},
    {name: "MASTERCLASS EXCLUSIVA", type: "property", zone: "mentoring", price: 280, class: "mentoring", constructions: 0},
    {name: "YOUTUBE MONETIZADO", type: "digital-station", price: 200, class: "digital-station"},
    {name: "MEDITACIÓN GURÚ", type: "property", zone: "mindset", price: 300, class: "mindset", constructions: 0},
    {name: "CARTA MOTIVACIONAL", type: "property", zone: "mindset", price: 300, class: "mindset", constructions: 0},
    {name: "REALIDAD DEL SISTEMA", type: "card", class: "special"},
    {name: "AYUNO INTERMITENTE", type: "property", zone: "mindset", price: 320, class: "mindset", constructions: 0},
    {name: "IR AL SISTEMA", type: "corner", class: "corner"},
    
    // Lado izquierdo (31-39) - CANCELACION (violeta) + NOMADA (azul oscuro) + FINALBOSS (negro)
    {name: "POLÉMICA EN X", type: "property", zone: "cancelacion", price: 350, class: "cancelacion", constructions: 0},
    {name: "TE FUNAN EN REDES", type: "property", zone: "cancelacion", price: 350, class: "cancelacion", constructions: 0},
    {name: "MENTE ALFA", type: "card", class: "special"},
    {name: "AIRBNB PARA STORIES", type: "property", zone: "nomada", price: 400, class: "nomada", constructions: 0},
    {name: "INSTAGRAM VERIFICADO", type: "digital-station", price: 200, class: "digital-station"},
    {name: "HOSTAL COMPARTIDO", type: "property", zone: "nomada", price: 400, class: "nomada", constructions: 0},
    {name: "PISO EN ANDORRA", type: "property", zone: "finalboss", price: 500, class: "finalboss", constructions: 0},
    {name: "REALIDAD DEL SISTEMA", type: "card", class: "special"},
    {name: "VIDEOLLAMADA LLADOS", type: "property", zone: "finalboss", price: 600, class: "finalboss", constructions: 0}
];

var menteAlfaCards = THEME.menteAlfaCards ? THEME.menteAlfaCards.slice() : [
    "🚀 Has invertido €997 en un curso. Avanza 3 casillas y cobra €300 por tu nueva mentalidad.",
    "📱 Publicaste tu transformación en X. Cobra €400 por patrocinios y roba otra carta.",
    "👨‍🏫 Tu mentor te dio like. Cobra €500 por el boost de credibilidad.",
    "🪞 Dices 'soy el mejor' al espejo. Repite turno y cobra €200 por autoestima.",
    "📚 Compraste libro motivacional. Paga €150 pero avanza 2 casillas por conocimiento.",
    "💪 Rutina matutina perfecta. Cobra €350 y avanza 2 casillas por disciplina.",
    "🎯 Manifiestas abundancia. Todos los jugadores te pagan €100 por tu energía.",
    "🎥 Video viral: Avanza hasta la propiedad más cara disponible y cómprala con 50% descuento.",
    "🧠 'Despierta ya'. Sal de la cárcel (mental) gratis. [GUARDABLE]",
    "🎙️ Podcast exitoso. Cobra €600 y elige una propiedad de otro jugador para comprarla al precio original.",
    "🧑‍🏫 Ofreces mentoring de mindset: cobra €500 de cada jugador.",
    "📱 Reels virales: Tira 3 dados y muévete la suma total.",
    "💰 Inviertes en ti: Paga €300 pero duplica el alquiler de todas tus propiedades por 3 turnos.",
    "🏖️ Fotos en Dubai: Cobra €600 y intercambia posiciones con cualquier jugador.",
    "🔥 Motivación extrema: Avanza hasta la siguiente propiedad sin dueño y cómprala gratis.",
    "📖 Sabiduría ancestral: Avanza 4 casillas y cobra €200 por cada propiedad que poseas.",
    "🧘 Meditación trascendental: Repite turno y cobra €100 por cada jugador en el juego.",
    "💎 Mentalidad de diamante: Cobra €800 y eres inmune a la siguiente carta negativa.",
    "✨ Manifiestas riqueza: Cobra €1000 y construye una mentoría gratis en cualquier propiedad tuya.",
    "🎓 Curso 'Desbloqueo Cuántico': Paga €1200 pero roba 2 propiedades de otros jugadores.",
    "🤝 Grupo mastermind secreto: Avanza 6 casillas y cobra €300 por networking.",
    "📺 Live con 10K espectadores: Cobra €700 y todos los jugadores te pagan €50.",
    "🚗 Content desde el Lambo: Cobra €500 y avanza a la casilla más cara del tablero.",
    "🎪 Evento motivacional: Cobra €400 de cada jugador por inspirarlos.",
    "👑 Mentalidad de rey: Roba la propiedad más valiosa de otro jugador y cobra €300.",
    "📵 Detox digital exitoso: Cobra €600 y construye mentorías gratis en 2 propiedades.",
    "💬 Canal premium: Cobra €800 y elige el próximo movimiento de cualquier jugador.",
    "🎯 Focus extremo: Cobra €500 y muévete directamente a cualquier casilla que elijas.",
    "📢 Conferencia magistral: Cobra €300 de cada jugador y avanza 3 casillas.",
    "👑 Acceso 'Nivel Dios': Paga €2000 pero controlas los próximos 2 turnos de cualquier jugador.",
    "💉 Tatuaje 'Never Give Up': Avanza 3 casillas y eres inmune a perder propiedades por 2 turnos.",
    "📅 Constancia épica: Cobra €600 y duplica el valor de construcción de todas tus propiedades.",
    "🏠🎯 Imperio en expansión: Roba 2 propiedades de otros jugadores y cobra €400.",
    "🔥 Foco láser: Elige cualquier propiedad del tablero y cómprala al 50% de su valor.",
    "🗝️ Mentalidad ganadora: Cobra €500 y roba 1 carta especial de otro jugador. [GUARDABLE]",
    "🎯 Dominas la competencia: Roba 1 propiedad y 1 carta especial de cada jugador."
];

var realidadSistemaCards = THEME.realidadSistemaCards ? THEME.realidadSistemaCards.slice() : [
    "🏛️ Hacienda te persigue: Paga €800 y retrocede 3 casillas por estrés fiscal.",
    "👩 Tu madre te dice que consigas trabajo: Pierdes turno y paga €300 por crisis existencial.",
    "🚫 Te cancelan por comentario antiguo: Retrocede 5 casillas y pierde 1 propiedad por reputación.",
    "😤 Guerra en el coworking: Paga €400 a cada jugador por mal ambiente.",
    "📶 WiFi del coche se cae: Pierdes €600 en ingresos y no puedes tirar dados el próximo turno.",
    "💳 Stripe te bloquea la cuenta: Pierdes €1500 y da €200 a cada jugador.",
    "📉 Cripto crash total: Pierdes €1200 y retrocede 4 casillas por depresión.",
    "🚪 Te expulsan del coworking: Pierde 2 propiedades y paga €500 de penalización.",
    "😒 'Tu lifestyle es fake': Todos los jugadores te roban €150 cada uno.",
    "😴 Te despiertas tarde: Retrocede 3 casillas y paga €200 por perder oportunidades.",
    "⭐ Review bomb masiva: Paga €600 y pierde la propiedad más valiosa.",
    "🍽️ Familia te rechaza: Avanza 2 casillas pero paga €400 por soledad.",
    "🏠 Vuelves con tus padres: Pierdes €800 y todas las construcciones de tus propiedades.",
    "☕ Adicción al café rota: Pierdes 2 turnos y paga €300 por rehabilitación.",
    "📄 Piratean tus cursos: Pierdes €800 y da €100 a cada jugador por contenido gratis.",
    "👥 Tu mejor amigo te copia: Pierde 1 propiedad y €400 por traición.",
    "📷 Equipo técnico roto: Paga €500 y no puedes cobrar alquileres por 2 turnos.",
    "🎙️ Podcast te rechaza: Pierdes turno y paga €300 por ego herido.",
    "📚 Libro de finanzas te salva: Cobra €400 y protégete de la próxima carta negativa. [GUARDABLE]",
    "🖼️ NFTs a cero: Pierdes €1000 y retrocede 3 casillas por FOMO perdido.",
    "📺 YouTube te desmonetiza: Pierdes €600 y da €100 a cada jugador por contenido gratis.",
    "📱 Vuelves a Instagram: Cobra €300 pero pierde 1 propiedad por distracción.",
    "📞 Headhunter te llama: Elige: cobra €1200 pero pierde 2 propiedades, o rechaza y paga €200.",
    "✏️ Errores ortográficos virales: Paga €400 a cada jugador por vergüenza ajena.",
    "🔄 Rebrand fallido: Paga €600 y intercambia tu propiedad más cara con la más barata de otro jugador.",
    "💔 Mastermind se disuelve: Pierde 2 propiedades y paga €500 por networking perdido.",
    "📝 Te plagian todo el contenido: Todos los jugadores cobran €200 de tus ideas.",
    "🤝 Colaboración falsa: Paga €600 y da tu propiedad más barata a otro jugador.",
    "💻 Hackean tu web: Pierdes €800 y no puedes cobrar alquileres por 3 turnos.",
    "💼 Trabajo estable te tienta: Cobra €1500 pero pierde 3 propiedades por falta de tiempo.",
    "🚗 Embargo del Lambo: Pierde tu propiedad más valiosa y paga €700 de multas.",
    "💡 Inspiras sin querer: Cobra €200 pero todos los jugadores avanzan 2 casillas gratis.",
    "🏠💔 Crisis de los 30: Pierde 2 propiedades y paga €600 por terapia.",
    "🔄 Robas ideas ajenas: Roba 1 propiedad pero paga €500 a cada jugador por karma.",
    "🗝️ Encuentras mentor real: Cobra €600 y protégete de las próximas 2 cartas negativas. [GUARDABLE]",
    "🎯 Hackeas la matrix: Roba 1 propiedad de cada jugador pero ve a la cárcel por 2 turnos."
];

// FUNCIONES DE CONFIGURACIÓN
function selectPlayerCount(count) {
    selectedPlayerCount = count;
    var buttons = document.querySelectorAll('.count-btn');
    for (var i = 0; i < buttons.length; i++) {
        buttons[i].classList.remove('selected');
    }
    event.target.classList.add('selected');
    generatePlayerInputs(count);
}

function generatePlayerInputs(count) {
    var container = document.getElementById('players-setup');
    var html = '<h3>Configuración de jugadores:</h3>';
    
    for (var i = 1; i <= count; i++) {
        html += '<div class="player-input">';
        html += '<div class="player-number player' + i + '-color">' + i + '</div>';
        html += '<input type="text" class="player-name-input" id="player' + i + '-name" placeholder="Nombre del Jugador ' + i + '" value="' + escapeHtml(defaultNames[i-1]) + '">';
        html += '<div class="avatar-selector">';
        
        for (var j = 0; j < playerAvatars.length; j++) {
            var selected = j === (i-1) ? 'selected' : '';
            html += '<button class="avatar-btn ' + selected + '" onclick="selectAvatar(' + i + ', \'' + escapeHtml(playerAvatars[j]) + '\', this)">' + escapeHtml(playerAvatars[j]) + '</button>';
        }
        
        html += '</div></div>';
    }
    
    container.innerHTML = html;
    validateSetup();
}

function selectAvatar(playerId, avatar, button) {
    var container = button.parentNode;
    var avatarButtons = container.querySelectorAll('.avatar-btn');
    for (var i = 0; i < avatarButtons.length; i++) {
        avatarButtons[i].classList.remove('selected');
    }
    button.classList.add('selected');
    validateSetup();
}

function validateSetup() {
    var isValid = true;
    for (var i = 1; i <= selectedPlayerCount; i++) {
        var nameInput = document.getElementById('player' + i + '-name');
        if (!nameInput || nameInput.value.trim() === '') {
            isValid = false;
            break;
        }
    }
    document.getElementById('start-button').disabled = !isValid;
}

function startGame() {
    players = [];
    for (var i = 1; i <= selectedPlayerCount; i++) {
        var nameInput = document.getElementById('player' + i + '-name');
        var selectedAvatar = document.querySelector('#players-setup .player-input:nth-child(' + (i+1) + ') .avatar-btn.selected');
        
        players.push({
            id: i,
            name: selectedAvatar.textContent + ' ' + nameInput.value.trim(),
            money: 2500,
            position: 0,
            properties: [],
            constructions: 0,
            bankrupt: false,
            inJail: false,
            jailTurns: 0,
            getOutCards: 0,
            followers: 100,           // Seguidores iniciales
            rank: 0,                  // Índice del rango actual
            totalMentorias: 0,        // Total de mentorías construidas
            turnsPlayed: 0           // Turnos jugados (para logros)
        });
    }
    
    document.getElementById('setup-screen').style.display = 'none';
    document.getElementById('game-container').style.display = 'block';
    
    gameState = 'playing';
    initializeProperties();
    initBoard();
    inicializarCartasGuardadas();
    proteccionesActivas = {}; // Inicializar protecciones
    deudasPendientes = {}; // Inicializar deudas
    contadorBancarrotas = {}; // Inicializar contador de bancarrotas
    
    // Inicializar nuevos sistemas LLADOS
    inicializarSistemasLlados();
    
    // Cargar sistema de sonidos
    loadSounds();
    
    updatePlayerDisplay();
    updatePlayerPieces();
    
    addLogEntry('🎮 ¡Arroyo-Poli iniciado con ' + selectedPlayerCount + ' jugadores!');
    addLogEntry('💰 Cada jugador empieza con €2500');
    addLogEntry('🎯 ¡Objetivo: Convertirse en el Alpha Máximo!');
    addLogEntry('🎲 ' + players[0].name + ' puede empezar tirando los dados');
}

// FUNCIONES PRINCIPALES DEL JUEGO
function rollDice() {
    if (gameState !== 'playing' || turnPhase !== 'roll' || players[currentPlayer-1].bankrupt) return;
    if (accionBloqueadaPorIntercambio()) {
        addLogEntry('🔄 Espera a que se resuelva tu oferta de intercambio (o cancélala)');
        return;
    }
    
    var player = players[currentPlayer - 1];
    
    if (player.inJail) {
        // Mostrar opciones de cárcel en lugar de tirar automáticamente
        mostrarOpcionesCarcel(player);
        return;
    }
    
    var dice1 = Math.floor(Math.random() * 6) + 1;
    var dice2 = Math.floor(Math.random() * 6) + 1;
    var total = dice1 + dice2;
    var isDouble = dice1 === dice2;
    lastRoll = total;

    document.getElementById('dice1').textContent = dice1;
    document.getElementById('dice2').textContent = dice2;
    
    playSound('neutral', 'rollDice');
    
    if (isDouble) {
        doblesConsecutivos++;
        document.getElementById('dice-result').textContent = 'Total: ' + total + ' (¡Dobles! ' + doblesConsecutivos + '/3)';
        addLogEntry('🎲 ' + players[currentPlayer-1].name + ' tiró ' + dice1 + ' + ' + dice2 + ' = ' + total + ' (¡Dobles! ' + doblesConsecutivos + '/3)');
        
        // Regla: 3 dobles seguidos = ir a la cárcel
        if (doblesConsecutivos >= 3) {
            addLogEntry('🏛️ ' + player.name + ' sacó 3 dobles seguidos y va a RETENCIÓN MUNICIPAL');
            player.inJail = true;
            player.jailTurns = 0;
            player.position = 10; // Posición de OSCURIDAD MENTAL
            doblesConsecutivos = 0;
            debeSeguitTirando = false;
            updatePlayerPieces();
            turnPhase = 'action';
            document.getElementById('roll-btn').disabled = true;
            finalizarTurnoAutomatico(900);
            return;
        }
        
        debeSeguitTirando = true;
    } else {
        doblesConsecutivos = 0;
        debeSeguitTirando = false;
        document.getElementById('dice-result').textContent = 'Total: ' + total;
        addLogEntry('🎲 ' + players[currentPlayer-1].name + ' tiró ' + dice1 + ' + ' + dice2 + ' = ' + total);
    }

    movePlayer(currentPlayer, total);
    
    turnPhase = 'action';
    document.getElementById('roll-btn').disabled = true;
    updateButtonStates();
}

// Avanza automáticamente al siguiente jugador cuando termina la acción de la casilla (o habilita tirar de nuevo si sacó dobles)
var autoNextTurnTimer = null;
function finalizarTurnoAutomatico(delayMs) {
    if (gameState !== 'playing') return;
    var wait = typeof delayMs === 'number' ? delayMs : 800;
    if (autoNextTurnTimer) {
        clearTimeout(autoNextTurnTimer);
        autoNextTurnTimer = null;
    }
    autoNextTurnTimer = setTimeout(function() {
        autoNextTurnTimer = null;
        if (gameState !== 'playing') return;
        var player = players[currentPlayer - 1];
        if (!player) return;

        // Si el jugador quedó eliminado en su turno, no puede tirar por dobles
        if (player.bankrupt) {
            debeSeguitTirando = false;
            doblesConsecutivos = 0;
            nextPlayer();
            return;
        }

        // Tirada extra comprada con prestigio
        if (!debeSeguitTirando && player.tiradasExtra > 0 && !player.inJail) {
            player.tiradasExtra--;
            debeSeguitTirando = true;
            addLogEntry('📈 ' + player.name + ' usa su tirada extra de prestigio');
        }

        // Si sacó dobles y no está en la cárcel, vuelve a tirar el mismo jugador
        if (debeSeguitTirando && !player.inJail && doblesConsecutivos < 3) {
            turnPhase = 'roll';
            var rollBtn = document.getElementById('roll-btn');
            if (rollBtn) rollBtn.disabled = false;
            updateButtonStates();
            addLogEntry('🎲 ¡' + player.name + ' sacó dobles y tira otra vez!');
            if (typeof window.showExtraRollNotification === 'function') {
                window.showExtraRollNotification(player.name);
            }
            return;
        }

        // Pasar automáticamente al siguiente jugador
        nextPlayer();
    }, wait);
}

function nextPlayer() {
    if (gameState !== 'playing') return;
    if (accionBloqueadaPorIntercambio()) {
        addLogEntry('🔄 No puedes pasar turno con una oferta de intercambio pendiente');
        return;
    }
    // Verificar si el jugador actual debe seguir tirando por dobles
    if (debeSeguitTirando) {
        addLogEntry('❌ ' + players[currentPlayer-1].name + ' debe seguir tirando por haber sacado dobles');
        return;
    }

    // Termina el turno del jugador saliente: si estaba controlado, se
    // consume uno de los turnos de control
    consumirTurnoControlado(currentPlayer);
    
    // Limpiar el estado anterior
    var cells = document.querySelectorAll('.cell');
    for (var i = 0; i < cells.length; i++) {
        cells[i].classList.remove('current-position');
    }
    
    // Resetear variables de dobles al cambiar de jugador
    doblesConsecutivos = 0;
    debeSeguitTirando = false;
    lastRoll = 0;
    
    // Avanzar saltando eliminados y a quien pierda turno por carta
    var intentos = 0;
    do {
        currentPlayer = (currentPlayer % players.length) + 1;
        intentos++;
        var candidato = players[currentPlayer - 1];
        if (!candidato.bankrupt && candidato.pierdeTurnos > 0 && !allPlayersExceptOneBankrupt()) {
            candidato.pierdeTurnos--;
            addLogEntry('⏸️ ' + candidato.name + ' pierde este turno');
            // Un turno perdido también consume el control sobre él
            consumirTurnoControlado(candidato.id);
            continue;
        }
        if (!candidato.bankrupt) break;
    } while (intentos <= players.length * 3 && !allPlayersExceptOneBankrupt());
    
    // Incrementar contador de turnos para el nuevo jugador
    players[currentPlayer - 1].turnsPlayed = (players[currentPlayer - 1].turnsPlayed || 0) + 1;
    var jugadorEntrante = players[currentPlayer - 1];
    if (jugadorEntrante.turnosAlquilerDoble > 0) jugadorEntrante.turnosAlquilerDoble--;
    if (jugadorEntrante.sinCobrarAlquilerTurnos > 0) jugadorEntrante.sinCobrarAlquilerTurnos--;
    if (jugadorEntrante.inmunePerderPropiedades > 0) jugadorEntrante.inmunePerderPropiedades--;
    if (jugadorEntrante.proteccionAlquilerTurnos > 0) jugadorEntrante.proteccionAlquilerTurnos--;
    
    turnPhase = 'roll';
    document.getElementById('roll-btn').disabled = false;
    
    playSound('neutral', 'nextPlayer');
    
    updatePlayerDisplay();
    highlightCurrentPosition();
    updateButtonStates();
    addLogEntry('🔄 Turno de ' + players[currentPlayer-1].name);
    
    checkWinCondition();
}

function buyProperty() {
    if (gameState !== 'playing' || accionBloqueadaPorIntercambio()) return;
    
    var player = players[currentPlayer - 1];
    if (!Array.isArray(player.properties)) player.properties = [];
    var cellData = boardCells[player.position];

    if (cellData.type === 'property' && cellData.fractional) {
        if (comprarParticipacion(player.position, player)) {
            cerrarOpcionesCasilla();
            finalizarTurnoAutomatico(800);
        }
        return;
    }
    
    var precioCompra = precioConDescuento(player, cellData.price || 0);
    if (cellData.type === 'property' && !cellData.owner && player.money >= precioCompra) {
        player.money -= precioCompra;
        consumirDescuento(player, cellData.price, precioCompra);
        player.properties.push(player.position);
        cellData.owner = player.id;
        cellData.constructions = 0;
        
        var cell = document.querySelector('[data-index="' + player.position + '"]');
        if (cell) {
            cell.classList.add('property-owned');
            cell.classList.add('owner-' + player.id);
        }
        
        var zone = zoneData[cellData.zone];
        addLogEntry('🏠 ' + player.name + ' compró ' + cellData.name + ' por €' + precioCompra);
        if (zone) {
            addLogEntry('💡 Zona ' + cellData.zone + ': mejora cuesta €' + zone.mentorCost + ', renta €' + zone.mentorRent);
        }
        
        // Ganar seguidores por comprar propiedad
        giveFollowers(player.id, 15, 'Comprar propiedad');
        
        // Verificar logros
        checkAchievement(player.id, 'alpha_velocidad');
        checkAchievement(player.id, 'primer_millonario');
        
        playSound('good', 'buyProperty');
        
        verificarMonopolio(cellData.zone, player.id);
        checkWinCondition();
        updateCellDisplay(player.position);
        updatePlayerDisplay();
        cerrarOpcionesCasilla();
        finalizarTurnoAutomatico(800);
    } else if (cellData.type === 'property' && cellData.owner) {
        addLogEntry('❌ Esta propiedad ya tiene dueño');
    } else if (cellData.type !== 'property') {
        addLogEntry('❌ No puedes comprar esta casilla');
    } else {
        addLogEntry('❌ No tienes suficiente dinero (necesitas €' + cellData.price + ')');
    }
}

function getParticipaciones(cellData) {
    // RTDB convierte las claves numéricas en array al leer ({1:25} vuelve
    // como [null,25]) y elimina objetos vacíos: la representación única
    // en cliente es objeto {jugadorId: porcentaje} con valores > 0
    var bruto = cellData.shareOwners;
    if (!bruto || typeof bruto !== 'object') {
        cellData.shareOwners = {};
        return cellData.shareOwners;
    }
    if (Array.isArray(bruto) || Object.keys(bruto).some(function(id) {
        return !(Number(bruto[id]) > 0);
    })) {
        var normalizado = {};
        Object.keys(bruto).forEach(function(id) {
            var porcentaje = Number(bruto[id]) || 0;
            if (porcentaje > 0) normalizado[id] = porcentaje;
        });
        cellData.shareOwners = normalizado;
    }
    return cellData.shareOwners;
}

function porcentajeDisponible(cellData) {
    var participaciones = getParticipaciones(cellData);
    var vendido = Object.keys(participaciones).reduce(function(total, playerId) {
        return total + (Number(participaciones[playerId]) || 0);
    }, 0);
    return Math.max(0, 100 - vendido);
}

// Reparte una cantidad entre copropietarios sin crear ni perder dinero
// por redondeo (antes €10 entre 4×25% pagaba €12)
function repartirCantidadEntreCopropietarios(cantidad, participaciones) {
    var ids = Object.keys(participaciones);
    var totalPorcentaje = ids.reduce(function(t, id) { return t + (Number(participaciones[id]) || 0); }, 0);
    var reparto = {};
    if (!ids.length || totalPorcentaje <= 0 || cantidad <= 0) return reparto;
    var asignado = 0;
    var restos = ids.map(function(id) {
        var exacto = cantidad * (Number(participaciones[id]) || 0) / totalPorcentaje;
        reparto[id] = Math.floor(exacto);
        asignado += reparto[id];
        return { id: id, resto: exacto - reparto[id] };
    });
    restos.sort(function(a, b) { return b.resto - a.resto; });
    var sobrante = cantidad - asignado;
    for (var i = 0; sobrante > 0 && i < restos.length; i++, sobrante--) {
        reparto[restos[i].id]++;
    }
    return reparto;
}

// Tras tocar participaciones, owner = mayor copropietario (o null)
function recalcularOwnerFraccionada(cellData) {
    if (!cellData.fractional) return;
    var participaciones = getParticipaciones(cellData);
    var ids = Object.keys(participaciones).filter(function(id) { return participaciones[id] > 0; });
    ids.forEach(function(id) { if (!(participaciones[id] > 0)) delete participaciones[id]; });
    if (!ids.length) {
        cellData.owner = null;
        return;
    }
    ids.sort(function(a, b) { return participaciones[b] - participaciones[a]; });
    cellData.owner = Number(ids[0]);
}

function valorPropiedadParaJugador(cellData, playerId) {
    if (!cellData.fractional) return cellData.price || 0;
    return Math.round((cellData.price || 0) * (Number(getParticipaciones(cellData)[playerId]) || 0) / 100);
}

// Descuento de prestigio: 10% en la próxima compra (propiedad,
// participación o estación); se consume solo si la compra se hace
function precioConDescuento(player, precio) {
    return player.descuentoPropiedad
        ? Math.round(precio * (1 - player.descuentoPropiedad)) : precio;
}
function consumirDescuento(player, precioOriginal, precioPagado) {
    if (player.descuentoPropiedad && precioPagado < precioOriginal) {
        player.descuentoPropiedad = 0;
        addLogEntry('📈 ' + player.name + ' usó su descuento de prestigio');
    }
}

function comprarParticipacion(position, player) {
    var cellData = boardCells[position];
    if (!cellData || !cellData.fractional) return false;

    var porcentaje = Math.min(cellData.shareSize || 25, porcentajeDisponible(cellData));
    if (porcentaje <= 0) {
        addLogEntry('❌ Ya se ha vendido el 100% de ' + cellData.name);
        return false;
    }

    var costeOriginal = Math.round(cellData.price * porcentaje / 100);
    var coste = precioConDescuento(player, costeOriginal);
    if (player.money < coste) {
        addLogEntry('❌ Necesitas €' + coste + ' para comprar el ' + porcentaje + '% de ' + cellData.name);
        return false;
    }

    var participaciones = getParticipaciones(cellData);
    player.money -= coste;
    consumirDescuento(player, costeOriginal, coste);
    participaciones[player.id] = (Number(participaciones[player.id]) || 0) + porcentaje;
    if (!cellData.owner) cellData.owner = player.id;
    if (player.properties.indexOf(position) === -1) player.properties.push(position);

    addLogEntry('🌳 ' + player.name + ' compró el ' + porcentaje + '% de ' + cellData.name + ' por €' + coste);
    updateCellDisplay(position);
    updatePlayerDisplay();
    return true;
}

function buildConstruction() {
    if (gameState !== 'playing' || accionBloqueadaPorIntercambio()) return;
    
    var player = players[currentPlayer - 1];
    var cellData = boardCells[player.position];
    
    var controlCompleto = !cellData.fractional || getParticipaciones(cellData)[player.id] === 100;
    if (cellData.hipotecada) {
        addLogEntry('🏦 No se puede construir en una propiedad hipotecada');
        return;
    }
    if (cellData.type === 'property' && cellData.owner === player.id && cellData.zone && controlCompleto) {
        var zone = zoneData[cellData.zone];
        var currentConstructions = cellData.constructions || 0;
        
        if (currentConstructions >= 4) {
            addLogEntry('❌ Ya tienes el Lanzamiento Final en esta propiedad');
            return;
        }
        
        var cost = zone.mentorCost;
        var tipoConstruccion = currentConstructions === 3 ? 'hotel' : 'casa';
        
        if (!verificarLimiteConstrucciones(tipoConstruccion)) {
            addLogEntry('❌ No hay ' + (tipoConstruccion === 'casa' ? 'casas' : 'hoteles') + ' disponibles');
            return;
        }
        
        if (player.money >= cost) {
            player.money -= cost;
            cellData.constructions = (cellData.constructions || 0) + 1;
            player.constructions++;
            usarConstruccion(tipoConstruccion);
            
            var constructionName = cellData.constructions === 4 ? 
                'Complejo premium' : 
                'Mejora ' + cellData.constructions;
            
            addLogEntry('🏗️ ' + player.name + ' construyó ' + constructionName + ' en ' + cellData.name + ' por €' + cost);
            addLogEntry('🏠 Quedan: ' + casasDisponibles + ' casas, ' + hotelesDisponibles + ' hoteles');
            
            // Incrementar contador de mentorías y ganar seguidores
            player.totalMentorias++;
            giveFollowers(player.id, 20, 'Construir mentoría');
            
            // Verificar logros
            checkAchievement(player.id, 'mentor_supremo');
            
            playSound('good', 'buildMentoria');
            
            updateCellDisplay(player.position);
            updatePlayerDisplay();
            cerrarOpcionesCasilla();
            finalizarTurnoAutomatico(800);
        } else {
            addLogEntry('❌ Necesitas €' + cost + ' para construir una mentoría');
        }
    } else {
        addLogEntry('❌ No puedes construir aquí');
    }
}



// ===== HIPOTECAS Y VENTA DE MEJORAS =====
// Hipotecar da el 50% del precio; deshipotecar cuesta ese importe +10%
// de interés. Mientras está hipotecada no cobra alquiler ni se puede
// construir en ella. Con mejoras no se puede hipotecar: primero se
// venden (mitad de su coste). El Parque solo se hipoteca con el 100%.

function valorHipoteca(cellData) {
    return Math.floor((cellData.price || 0) / 2);
}
function costeDeshipoteca(cellData) {
    // *11/10 y no *1.1: 110*1.1 = 121.00000000000001 y ceil cobraba €122
    return Math.ceil(valorHipoteca(cellData) * 11 / 10);
}
// Gestionar bienes solo en el turno del dueño y desde el cliente que
// actúa por él (él mismo o quien controla su turno), sin oferta pendiente
function puedeGestionarPropiedades(playerId) {
    return gameState === 'playing' && playerId === currentPlayer &&
        esActorLocalDe(playerId) && !intercambioPendiente() && !subastaActiva;
}
function esPropiedadGestionable(cellData, playerId) {
    if (!cellData || cellData.owner !== playerId) return false;
    if (cellData.fractional && getParticipaciones(cellData)[playerId] !== 100) {
        return false;
    }
    return cellData.type === 'property' || cellData.type === 'digital-station';
}
function recalcularConstruccionesJugador(playerId) {
    var player = players[playerId - 1];
    if (!player) return;
    player.constructions = (player.properties || []).reduce(function(total, pos) {
        return total + ((boardCells[pos] && boardCells[pos].constructions) || 0);
    }, 0);
}
function refrescarTrasGestion(posicion) {
    if (posicion !== undefined && posicion !== null) updateCellDisplay(posicion);
    updatePlayerDisplay();
    var popup = document.getElementById('popup-propiedades');
    if (popup && popup.style.display !== 'none') showPlayerProperties();
}

function hipotecarPropiedad(posicion) {
    var player = players[currentPlayer - 1];
    var cellData = boardCells[posicion];
    if (!puedeGestionarPropiedades(currentPlayer) ||
            !esPropiedadGestionable(cellData, currentPlayer)) {
        addLogEntry('🏦 Solo puedes hipotecar tus propiedades completas en tu turno');
        return;
    }
    if (cellData.hipotecada) {
        addLogEntry('🏦 ' + cellData.name + ' ya está hipotecada');
        return;
    }
    if ((cellData.constructions || 0) > 0) {
        addLogEntry('🏦 Vende primero las mejoras de ' + cellData.name);
        return;
    }
    var valor = valorHipoteca(cellData);
    cellData.hipotecada = true;
    player.money += valor;
    addLogEntry('🏦 ' + player.name + ' hipotecó ' + cellData.name +
        ' por €' + valor + ' (deshipotecar: €' + costeDeshipoteca(cellData) + ')');
    pagarDeudas(player.id);
    refrescarTrasGestion(posicion);
}

function deshipotecarPropiedad(posicion) {
    var player = players[currentPlayer - 1];
    var cellData = boardCells[posicion];
    if (!puedeGestionarPropiedades(currentPlayer) ||
            !esPropiedadGestionable(cellData, currentPlayer) ||
            !cellData.hipotecada) {
        return;
    }
    var coste = costeDeshipoteca(cellData);
    if (player.money < coste) {
        addLogEntry('🏦 Necesitas €' + coste + ' para deshipotecar ' + cellData.name);
        return;
    }
    player.money -= coste;
    cellData.hipotecada = false;
    addLogEntry('🏦 ' + player.name + ' deshipotecó ' + cellData.name +
        ' por €' + coste + ' (con interés del 10%)');
    refrescarTrasGestion(posicion);
}

function venderConstrucciones(posicion) {
    var player = players[currentPlayer - 1];
    var cellData = boardCells[posicion];
    if (!puedeGestionarPropiedades(currentPlayer) ||
            !esPropiedadGestionable(cellData, currentPlayer) ||
            !(cellData.constructions > 0) || !cellData.zone ||
            !zoneData[cellData.zone]) {
        return;
    }
    var mejoras = cellData.constructions;
    var reembolso = Math.floor(mejoras * zoneData[cellData.zone].mentorCost / 2);
    // Devolver el suministro: con complejo premium (4) solo vuelve el
    // hotel; las casas ya volvieron al construirlo
    if (mejoras === 4) liberarConstruccion('hotel', 1);
    else liberarConstruccion('casa', mejoras);
    cellData.constructions = 0;
    player.money += reembolso;
    recalcularConstruccionesJugador(player.id);
    addLogEntry('🏗️ ' + player.name + ' vendió las mejoras de ' + cellData.name +
        ' por €' + reembolso);
    pagarDeudas(player.id);
    refrescarTrasGestion(posicion);
}

function cerrarPropiedades() {
    document.getElementById('popup-propiedades').style.display = 'none';
    // Si veníamos del popup de renta a hipotecar para pagar, volver a él
    // con el botón actualizado según el dinero nuevo
    if (rentaPendiente) {
        mostrarPopupRenta(rentaPendiente.player, rentaPendiente.owner,
            rentaPendiente.cellData, rentaPendiente.rent);
    } else if (impuestoPendienteTrasHipoteca) {
        var pendiente = impuestoPendienteTrasHipoteca;
        impuestoPendienteTrasHipoteca = null;
        mostrarPopupImpuesto(pendiente.player, pendiente.cellData);
    }
}


// Alquiler que cobra hoy una propiedad (para su tarjeta de título)
function alquilerActual(cellData, posicion, playerId) {
    if (!cellData || cellData.hipotecada) return 0;
    if (cellData.type === 'digital-station') {
        var estaciones = boardCells.filter(function(c) {
            return c.type === 'digital-station' && c.owner === cellData.owner;
        }).length;
        var datos = (window.GAME_THEME && window.GAME_THEME.digitalStationData) ||
            { baseRent: [25, 50, 100, 200] };
        return datos.baseRent[Math.max(0, Math.min(3, estaciones - 1))] || 0;
    }
    var renta = calculateRent(cellData, posicion);
    if (cellData.fractional) {
        renta = Math.round(renta *
            (Number(getParticipaciones(cellData)[playerId]) || 0) / 100);
    }
    return renta;
}
// Piezas físicas en miniatura para la tarjeta de título
function piezasTituloHtml(cellData, playerId) {
    if (cellData.fractional) {
        var pct = Number(getParticipaciones(cellData)[playerId]) || 0;
        var cuartos = '';
        for (var i = 0; i < 4; i++) {
            cuartos += '<span class="cuarto-parque' +
                (i < Math.round(pct / 25) ? '' : ' libre') + '"' +
                (i < Math.round(pct / 25)
                    ? ' style="background:' + getPlayerColor(playerId) + '"' : '') +
                '></span>';
        }
        return '<span class="cuartos-parque titulo-cuartos">' + cuartos +
            '</span> 🌳 ' + pct + '% del Parque';
    }
    var constructions = cellData.constructions || 0;
    if (constructions >= 4) {
        return '<span class="pieza-hotel">H</span> Hotel';
    }
    if (constructions > 0) {
        var casitas = '';
        for (var c = 0; c < constructions; c++) {
            casitas += '<span class="casita"></span>';
        }
        return '<span class="casitas">' + casitas + '</span> ' +
            constructions + ' casa(s)';
    }
    return cellData.type === 'digital-station'
        ? '🚆 Estación' : 'Sin construir';
}

function showPlayerProperties() {
    var miId = idJugadorLocal() || currentPlayer;
    var player = players[miId - 1] || players[currentPlayer - 1];
    if (!player) return;
    if (!Array.isArray(player.properties)) player.properties = [];
    var gestionable = puedeGestionarPropiedades(player.id);
    var popup = document.getElementById('popup-propiedades');
    var resumen = document.getElementById('propiedades-resumen');
    var lista = document.getElementById('propiedades-lista');
    document.getElementById('propiedades-titulo').textContent =
        '📊 PROPIEDADES DE ' + player.name.toUpperCase();

    var totalValor = 0;
    player.properties.forEach(function(pos) {
        totalValor += valorPropiedadParaJugador(boardCells[pos], player.id);
    });
    var totalDeudas = (deudasPendientes[player.id] || []).reduce(function(t, d) {
        return t + d.cantidad;
    }, 0);
    resumen.innerHTML =
        '💰 Efectivo: €' + player.money +
        ' · 🏠 Valor en propiedades: €' + totalValor +
        ' · 📊 Patrimonio: €' + (player.money + totalValor) +
        (totalDeudas ? ' · 💳 Deudas: €' + totalDeudas : '') +
        '<br><small>🏦 Hipotecar da el 50% del precio; deshipotecar cuesta ' +
        'ese importe +10%. Hipotecada no cobra alquiler. Vender mejoras ' +
        'devuelve la mitad de su coste.' +
        (gestionable ? '' : ' Solo puedes gestionarlas en tu turno.') + '</small>';

    lista.innerHTML = '';
    if (!player.properties.length) {
        lista.innerHTML = '<div class="intercambio-vacio">Sin propiedades todavía</div>';
    }
    player.properties.forEach(function(pos) {
        var cellData = boardCells[pos];
        if (!cellData) return;
        var fila = document.createElement('div');
        fila.className = 'propiedad-fila titulo-propiedad' +
            (cellData.hipotecada ? ' titulo-hipotecada' : '');
        // Tarjeta de título física: franja de la zona, nombre, alquiler
        // y estado con sus piezas (casitas/hotel/participación)
        var franja = document.createElement('div');
        franja.className = 'titulo-franja';
        franja.style.background = colorZona(cellData);
        franja.textContent = cellData.type === 'digital-station'
            ? '🚆 CERCANÍAS'
            : String(cellData.zone || '').toUpperCase();
        fila.appendChild(franja);
        var alquiler = alquilerActual(cellData, pos, player.id);
        var detalle = '💰 Valor €' + valorPropiedadParaJugador(cellData, player.id) +
            ' · Alquiler ' + (cellData.hipotecada ? '€0 (hipotecada)' : '€' + alquiler);
        var info = document.createElement('div');
        info.className = 'propiedad-info';
        info.innerHTML = '<strong>' + escapeHtml(cellData.name) + '</strong><br>' +
            escapeHtml(detalle) +
            '<span class="titulo-piezas">' + piezasTituloHtml(cellData, player.id) + '</span>' +
            (cellData.hipotecada
                ? '<span class="sello-hipoteca titulo-sello">HIPOTECADA</span>' : '');
        fila.appendChild(info);

        var acciones = document.createElement('div');
        acciones.className = 'propiedad-acciones';
        function botonAccion(texto, accion, habilitado, titulo) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = texto;
            btn.disabled = !habilitado;
            if (titulo) btn.title = titulo;
            btn.onclick = function() { accion(pos); };
            acciones.appendChild(btn);
        }
        var completa = esPropiedadGestionable(cellData, player.id);
        if (cellData.constructions > 0 && cellData.zone && zoneData[cellData.zone]) {
            var reembolso = Math.floor(
                cellData.constructions * zoneData[cellData.zone].mentorCost / 2);
            botonAccion('🏗️ Vender mejoras (€' + reembolso + ')',
                venderConstrucciones, gestionable && completa);
        }
        if (cellData.hipotecada) {
            botonAccion('🏦 Deshipotecar (€' + costeDeshipoteca(cellData) + ')',
                deshipotecarPropiedad,
                gestionable && completa && player.money >= costeDeshipoteca(cellData),
                player.money < costeDeshipoteca(cellData)
                    ? 'No tienes dinero suficiente' : '');
        } else {
            var puedeHipotecar = gestionable && completa &&
                !(cellData.constructions > 0);
            botonAccion('🏦 Hipotecar (€' + valorHipoteca(cellData) + ')',
                hipotecarPropiedad, puedeHipotecar,
                !completa ? 'Necesitas el 100% de la propiedad'
                    : (cellData.constructions > 0
                        ? 'Vende primero las mejoras' : ''));
        }
        fila.appendChild(acciones);
        lista.appendChild(fila);
    });
    popup.style.display = 'flex';
}

function endGame() {
    if (confirm('¿Estás seguro de que quieres terminar el juego?')) {
        gameState = 'ended';
        
        var results = [];
        for (var i = 0; i < players.length; i++) {
            var player = players[i];
            var propertyValue = 0;
            for (var j = 0; j < player.properties.length; j++) {
                propertyValue += boardCells[player.properties[j]].price || 0;
            }
            
            results.push({
                name: player.name,
                money: player.money,
                propertyValue: propertyValue,
                total: player.money + propertyValue,
                bankrupt: player.bankrupt
            });
        }
        
        results.sort(function(a, b) { return b.total - a.total; });
        
        var resultText = '🏆 RESULTADOS FINALES:\n\n';
        for (var i = 0; i < results.length; i++) {
            var position = i + 1;
            var emoji = position === 1 ? '👑' : position === 2 ? '🥈' : position === 3 ? '🥉' : '💀';
            resultText += emoji + ' ' + position + '. ' + results[i].name + '\n';
            resultText += '   💰 Dinero: €' + results[i].money + '\n';
            resultText += '   🏠 Propiedades: €' + results[i].propertyValue + '\n';
            resultText += '   📊 Total: €' + results[i].total + (results[i].bankrupt ? ' (Bancarrota)' : '') + '\n\n';
        }
        
        alert(resultText);
    }
}


function hideCard() {
    var el = document.getElementById('card-display');
    if (el) el.style.display = 'none';
}

function handleCellClick(index) {
    var cellData = boardCells[index];
    if (cellData) {
        addLogEntry('ℹ️ ' + cellData.name + ' - ' + (cellData.type || 'especial'));
    }
}

function showRules() {
    var rules = '🎮 REGLAS DE ARROYO-POLI\n\n🎯 OBJETIVO:\n- Ser el último jugador sin bancarrota\n- O reunir Castillo de Colomares e Higuerón Resort\n\n💰 ECONOMÍA:\n- Empiezas con €2500\n- Ganas €500 al completar una vuelta\n\n🏗️ MEJORAS:\n- Compra lugares para cobrar alquiler\n- Construye mejoras para aumentar la renta\n- 4 mejoras alcanzan la renta máxima\n\n🌳 PARQUE DE LA PALOMA:\n- Se compra en participaciones del 25%\n- Hasta cuatro jugadores pueden compartirlo\n- El alquiler se reparte de forma proporcional\n\n🏆 ZONAS:\n- Poseer una zona completa duplica el alquiler base\n\n🚆 CERCANÍAS:\n- Las cuatro estaciones se compran por separado\n- Alquiler escalado: 1=€25, 2=€50, 3=€100, 4=€200\n\n🔨 SUBASTAS:\n- Puedes subastar las propiedades que no compres\n\n🏛️ RETENCIÓN MUNICIPAL:\n- Sales con dobles, después de 3 turnos o pagando €50\n\n🔄 INTERCAMBIO:\n- En tu turno propón propiedades, dinero y cartas; el otro acepta o rechaza\n- Tu turno queda en pausa hasta que responda\n\n🏦 HIPOTECAS:\n- Hipotecar da el 50% del precio y deja de cobrar alquiler\n- Deshipotecar cuesta ese importe +10% de interés\n- Vende las mejoras (mitad de su coste) antes de hipotecar\n\n🎮 CONTROL DE TURNOS:\n- Convenio/Concesión: decides en el/los próximo(s) turno(s) de otro jugador\n\n🃏 CARTAS:\n- Hay una casilla BRISA DEL MAR y una LEVANTE Y OBRAS\n\n💀 BANCARROTA:\n- Si no puedes pagar, se crea una deuda\n- 3 bancarrotas eliminan al jugador\n\n⌨️ ATAJOS:\n- ESPACIO: Tirar dados\n- ENTER: Siguiente jugador';
    
    alert(rules);
}

function showZoneInfo(zoneName) {
    var zone = zoneData[zoneName];
    if (!zone) return;
    
    var info = '📊 INFORMACIÓN DE ZONA: ' + zoneName.toUpperCase() + '\n\n';
    info += '💰 Costo de mejora: €' + zone.mentorCost + '\n';
    info += '💸 Renta por mejora: €' + zone.mentorRent + '\n';
    info += '⭐ Renta del complejo premium: €' + zone.maxRent + '\n\n';
    info += '🏠 PROPIEDADES EN ESTA ZONA:\n';
    
    for (var i = 0; i < boardCells.length; i++) {
        var property = boardCells[i];
        if (property.zone === zoneName) {
            info += '- ' + property.name + ' (€' + property.price + ')\n';
            if (property.owner) {
                var owner = players[property.owner - 1];
                info += '  👤 Propietario: ' + owner.name + '\n';
                info += '  🏗️ Construcciones: ' + (property.constructions || 0) + '\n';
            }
        }
    }
    
    alert(info);
}

// FUNCIONES AUXILIARES
function calculateRent(cellData, position) {
    if (!cellData.zone || !zoneData[cellData.zone]) {
        return Math.floor(cellData.price * 0.1);
    }
    
    var zone = zoneData[cellData.zone];
    var constructions = cellData.constructions || 0;
    
    if (constructions === 0) {
        return Math.floor(cellData.price * 0.1);
    } else if (constructions < 4) {
        return zone.mentorRent * constructions;
    } else {
        return zone.maxRent;
    }
}

// ===== PIEZAS FÍSICAS DE COMPRA (como en el juego de mesa) =====
// Al comprar se coloca sobre la casilla la pieza del propietario (disco
// de su color con su avatar), las casitas verdes / el hotel rojo al
// construir, los cuartos de colores en el Parque y el sello de
// hipotecada. Todo sale del estado ya sincronizado (owner,
// constructions, shareOwners, hipotecada), así que se ve igual en
// todos los clientes y al recargar, sin tocar reglas ni red.
var COLORES_ZONA = {
    arroyo: '#7fc8bc', centro: '#f2a65a', costa: '#3aa7c9',
    marina: '#3586a6', parques: '#5da84e', hoteles: '#e6a23c',
    sierra: '#a9714b', monumentos: '#b678c4', exclusiva: '#073b4c'
};
function colorZona(cellData) {
    if (cellData.type === 'digital-station') return '#075985';
    return COLORES_ZONA[cellData.zone] || '#0b6e77';
}
function avatarJugador(playerId) {
    var p = players && players[playerId - 1];
    if (!p || !p.name) return '👤';
    var espacio = p.name.indexOf(' ');
    return espacio > 0 ? p.name.substring(0, espacio) : '👤';
}
function nombreJugador(playerId) {
    var p = players && players[playerId - 1];
    return p ? p.name : ('Jugador ' + playerId);
}
// Firma del estado físico: si no cambia, no se redibuja (y la
// animación de colocación no se repite en cada refresco)
var firmaFisicaPrevia = {};
function firmaFisica(cellData) {
    var shares = cellData.fractional
        ? Object.keys(getParticipaciones(cellData)).sort().map(function(id) {
            return id + ':' + cellData.shareOwners[id];
        }).join(',')
        : '';
    return [cellData.owner || 0, cellData.constructions || 0,
        cellData.hipotecada ? 1 : 0, shares].join('|');
}

function updateCellDisplay(position) {
    var cell = document.querySelector('[data-index="' + position + '"]');
    var cellData = boardCells[position];
    if (!cell || !cellData) return;

    cell.classList.remove('property-owned');
    cell.classList.toggle('fractional-property', Boolean(cellData.fractional));
    cell.classList.toggle('hipotecada', Boolean(cellData.hipotecada));
    for (var p = 1; p <= 6; p++) {
        cell.classList.remove('owner-' + p);
    }
    if (cellData.owner) {
        cell.classList.add('property-owned');
        cell.classList.add('owner-' + cellData.owner);
        cell.style.setProperty('--owner-color', getPlayerColor(cellData.owner));
    } else {
        cell.style.removeProperty('--owner-color');
    }

    var firma = firmaFisica(cellData);
    var previa = firmaFisicaPrevia[position];
    var existente = cell.querySelector('.piezas-fisicas');
    if (existente && existente.getAttribute('data-firma') === firma) return;
    if (existente) existente.remove();
    var selloViejo = cell.querySelector('.sello-hipoteca');
    if (selloViejo) selloViejo.remove();
    var cuartosViejos = cell.querySelector('.fractional-owners');
    if (cuartosViejos) cuartosViejos.remove();
    firmaFisicaPrevia[position] = firma;

    var participaciones = cellData.fractional ? getParticipaciones(cellData) : {};
    var idsCopropietarios = Object.keys(participaciones)
        .filter(function(id) { return participaciones[id] > 0; });
    if (!cellData.owner && !idsCopropietarios.length) return;

    // Solo se anima cuando el estado cambia de verdad (compra,
    // construcción, hipoteca…), no en el primer dibujo tras recargar
    var animar = previa !== undefined && previa !== firma;
    var duenoAnterior = previa ? Number(previa.split('|')[0]) : 0;

    var piezas = document.createElement('div');
    piezas.className = 'construction-indicator piezas-fisicas' +
        (animar ? ' recien-colocada' : '');
    piezas.setAttribute('data-firma', firma);

    if (cellData.fractional) {
        // Parque: cuatro cuartos físicos, cada 25% del color de su dueño
        var cuartos = document.createElement('div');
        cuartos.className = 'cuartos-parque';
        var listaCuartos = [];
        idsCopropietarios.forEach(function(id) {
            var n = Math.round((Number(participaciones[id]) || 0) / 25);
            for (var i = 0; i < n && listaCuartos.length < 4; i++) {
                listaCuartos.push(Number(id));
            }
        });
        while (listaCuartos.length < 4) listaCuartos.push(0);
        listaCuartos.forEach(function(id) {
            var cuarto = document.createElement('span');
            cuarto.className = 'cuarto-parque' + (id ? '' : ' libre');
            if (id) {
                cuarto.style.background = getPlayerColor(id);
                cuarto.title = nombreJugador(id) + ' · ' + participaciones[id] + '%';
            } else {
                cuarto.title = 'Participación libre (25%)';
            }
            cuartos.appendChild(cuarto);
        });
        piezas.appendChild(cuartos);
        piezas.title = 'Copropiedad: ' + idsCopropietarios.map(function(id) {
            return nombreJugador(Number(id)) + ' ' + participaciones[id] + '%';
        }).join(' · ');
    } else if (cellData.owner) {
        // Disco del propietario, como la ficha puesta sobre su casilla
        var marcador = document.createElement('span');
        marcador.className = 'marcador-propietario';
        marcador.style.background = getPlayerColor(cellData.owner);
        marcador.textContent = avatarJugador(cellData.owner);
        marcador.title = 'Propiedad de ' + nombreJugador(cellData.owner);
        piezas.appendChild(marcador);

        var constructions = cellData.constructions || 0;
        if (constructions >= 4) {
            var hotel = document.createElement('span');
            hotel.className = 'pieza-hotel';
            hotel.textContent = 'H';
            hotel.title = nombreJugador(cellData.owner) + ' · Hotel (complejo premium)';
            piezas.appendChild(hotel);
        } else if (constructions > 0) {
            var casitas = document.createElement('span');
            casitas.className = 'casitas';
            casitas.title = nombreJugador(cellData.owner) + ' · ' +
                constructions + ' casa(s)';
            for (var c = 0; c < constructions; c++) {
                var casita = document.createElement('span');
                casita.className = 'casita';
                casitas.appendChild(casita);
            }
            piezas.appendChild(casitas);
        } else if (cellData.type === 'digital-station') {
            var tren = document.createElement('span');
            tren.className = 'pieza-estacion';
            tren.textContent = '🚆';
            tren.title = 'Estación de ' + nombreJugador(cellData.owner);
            piezas.appendChild(tren);
        }
        piezas.title = marcador.title;
    }
    cell.appendChild(piezas);

    if (cellData.hipotecada) {
        var sello = document.createElement('div');
        sello.className = 'sello-hipoteca';
        sello.textContent = 'HIPOTECADA';
        sello.title = 'Hipotecada: no cobra alquiler';
        cell.appendChild(sello);
    }

    // Momento de compra: la tarjeta de título se entrega sobre la
    // casilla cuando aparece un dueño nuevo (no al construir/hipotecar)
    if (animar && cellData.owner && duenoAnterior !== cellData.owner &&
            !cellData.fractional) {
        var tarjeta = document.createElement('div');
        tarjeta.className = 'tarjeta-entregada';
        tarjeta.innerHTML =
            '<span class="tarjeta-entregada-franja" style="background:' +
                colorZona(cellData) + '"></span>' +
            '<span class="tarjeta-entregada-nombre">' +
                escapeHtml(cellData.name) + '</span>' +
            '<span class="tarjeta-entregada-dueno" style="background:' +
                getPlayerColor(cellData.owner) + '">' +
                escapeHtml(avatarJugador(cellData.owner)) + '</span>';
        cell.appendChild(tarjeta);
        setTimeout(function() { tarjeta.remove(); }, 1600);
    }
    if (animar) {
        setTimeout(function() { piezas.classList.remove('recien-colocada'); }, 1000);
    }
}

// Nueva función para obtener el color del jugador
function getPlayerColor(playerId) {
    var playerColors = {
        1: '#e74c3c', // Rojo
        2: '#3498db', // Azul
        3: '#2ecc71', // Verde
        4: '#f1c40f', // Amarillo
        5: '#9b59b6', // Púrpura
        6: '#1abc9c'  // Turquesa
    };
    return playerColors[playerId] || '#95a5a6'; // Gris por defecto
}

// Función para actualizar todas las propiedades compradas y construcciones del tablero
function updateAllConstructions() {
    if (!Array.isArray(boardCells)) return;
    for (var i = 0; i < boardCells.length; i++) {
        var cellData = boardCells[i];
        if (cellData && (cellData.type === 'property' || cellData.type === 'digital-station')) {
            updateCellDisplay(i);
        }
    }
}

function movePlayer(playerId, steps) {
    var player = players[playerId - 1];
    var oldPosition = player.position;
    
    // Validar que steps sea un número válido
    if (isNaN(steps) || steps < 0) {
        addLogEntry('❌ Error: movimiento inválido (' + steps + ')');
        return;
    }
    
    // Desplazar al jugador el número de casillas indicado (sentido horario)
    var newPosition = (oldPosition + steps) % boardCells.length;
    player.position = newPosition;

    // Verificar si pasó por el inicio (posición 0 = DESPERTAR DEL SISTEMA)
    if (oldPosition + steps >= boardCells.length) {
        player.money += 500;
        addLogEntry('💰 ' + player.name + ' completó la vuelta en Plaza de España y ganó €500');
        
        // Intentar pagar deudas automáticamente
        pagarDeudas(playerId);
    }

    updatePlayerDisplay();
    updatePlayerPieces();
    highlightCurrentPosition();

    setTimeout(function() {
        handleLanding(playerId, player.position);
    }, 500);
}

function handleLanding(playerId, position) {
    var player = players[playerId - 1];
    var cellData = boardCells[position];
    if (!player || !cellData) {
        finalizarTurnoAutomatico(800);
        return;
    }

    addLogEntry('📍 ' + player.name + ' llegó a: ' + cellData.name);

    if (cellData.type === 'card') {
        mostrarPopupCarta(cellData.name, playerId);
    } else if (cellData.type === 'property') {
        handlePropertyLanding(player, cellData, position);
    } else if (cellData.type === 'digital-station') {
        handleDigitalStation(player, cellData, position);
    } else if (cellData.type === 'tax') {
        handleTax(player, cellData);
    } else if (cellData.type === 'special-action') {
        handleSpecialAction(player, cellData);
    } else if (cellData.type === 'jail') {
        // Caer de visita en Retención Municipal: sin efecto, fin de turno
        // (o repetir tirada si sacó dobles, vía finalizarTurnoAutomatico)
        if (player.inJail) {
            mostrarOpcionesCarcel(player);
        } else {
            addLogEntry('🏛️ ' + player.name + ' está de visita en Retención Municipal');
            updatePlayerDisplay();
            finalizarTurnoAutomatico(800);
        }
    } else if (cellData.type === 'corner') {
        handleCorner(player, cellData);
    } else {
        // Tipo desconocido: nunca dejar el turno colgado
        updatePlayerDisplay();
        finalizarTurnoAutomatico(800);
    }
}

function handlePropertyLanding(player, cellData, position) {
    var puedeComprarParte = cellData.fractional && porcentajeDisponible(cellData) > 0;
    var esCopropietario = cellData.fractional && Boolean(getParticipaciones(cellData)[player.id]);
    var hayCopropietariosAjenos = cellData.fractional && Object.keys(getParticipaciones(cellData))
        .some(function(id) { return Number(id) !== player.id; });

    // Hipotecada: no cobra alquiler (salvo copropietarios del Parque,
    // donde la hipoteca solo existe con el 100% y bloquea todo)
    if (cellData.hipotecada && cellData.owner && cellData.owner !== player.id &&
            !esCopropietario) {
        addLogEntry('🏦 ' + cellData.name + ' está hipotecada: sin alquiler');
        updatePlayerDisplay();
        finalizarTurnoAutomatico(800);
        return;
    }

    // Carta «no puedes cobrar alquileres»: el dueño no cobra este turno
    var duenoSinCobrar = cellData.owner && players[cellData.owner - 1] &&
        players[cellData.owner - 1].sinCobrarAlquilerTurnos > 0 && cellData.owner !== player.id;
    if (duenoSinCobrar && !esCopropietario) {
        addLogEntry('🚫 ' + players[cellData.owner - 1].name + ' no puede cobrar alquileres ahora');
        updatePlayerDisplay();
        finalizarTurnoAutomatico(800);
        return;
    }

    // Parque de la Paloma: si hay copropietarios ajenos se paga alquiler
    // aunque queden participaciones libres (antes se evitaba con Continuar)
    if (hayCopropietariosAjenos && !esCopropietario) {
        var ownerParque = players[cellData.owner - 1] || player;
        mostrarPopupRenta(player, ownerParque, cellData, calculateRentAdvanced(cellData, position));
        return;
    }

    if (!cellData.owner || puedeComprarParte) {
        var precioDisponible = cellData.fractional
            ? Math.round(cellData.price * Math.min(cellData.shareSize || 25, porcentajeDisponible(cellData)) / 100)
            : cellData.price;
        addLogEntry('🏠 ' + cellData.name + ' está disponible por €' + precioDisponible);
        if (cellData.zone && zoneData[cellData.zone]) {
            addLogEntry('💡 Zona ' + cellData.zone + ': mejora cuesta €' + zoneData[cellData.zone].mentorCost);
        }
        // Mostrar popup de opciones en lugar de subasta automática
        mostrarOpcionesCasilla(player, cellData, position);
    } else if (cellData.owner !== player.id && !esCopropietario) {
        var owner = players[cellData.owner - 1];
        var rent = calculateRentAdvanced(cellData, position);
        
        // Mostrar popup de renta en lugar de pago automático
        mostrarPopupRenta(player, owner, cellData, rent);
        return; // Salir aquí para evitar updatePlayerDisplay duplicado
    } else {
        addLogEntry('🏠 ' + player.name + ' está en su propia propiedad');
        var puedeConstruirAqui = cellData.zone && cellData.constructions < 4 &&
            !cellData.hipotecada && player.money >= zoneData[cellData.zone].mentorCost;
        if (puedeConstruirAqui || cellData.hipotecada ||
                cellData.constructions > 0) {
            // Construir, deshipotecar, vender mejoras o hipotecar
            mostrarOpcionesCasilla(player, cellData, position);
        } else {
            updatePlayerDisplay();
            finalizarTurnoAutomatico(800);
            return;
        }
    }
    updatePlayerDisplay();
}

function handleTax(player, cellData) {
    mostrarPopupImpuesto(player, cellData);
}

function handleSpecialAction(player, cellData) {
    if (cellData.effect === 'lose_turn') {
        addLogEntry('😴 ' + player.name + ' come en el coche y pierde el turno');
        debeSeguitTirando = false;
        doblesConsecutivos = 0;
        finalizarTurnoAutomatico(700);
    } else if (cellData.effect === 'wifi_premium') {
        mostrarPopupWifiPremium(player);
    } else if (cellData.effect === 'instagram_verificado') {
        mostrarPopupInstagramVerificado(player);
    } else {
        finalizarTurnoAutomatico(800);
    }
}

function handleCorner(player, cellData) {
    switch(cellData.name) {
        case "PLAZA DE ESPAÑA":
            addLogEntry('🏘️ ' + player.name + ' está en PLAZA DE ESPAÑA');
            finalizarTurnoAutomatico(800);
            break;
        case "RETENCIÓN MUNICIPAL":
            if (!player.inJail) {
                player.inJail = true;
                player.jailTurns = 0;
                debeSeguitTirando = false;
                doblesConsecutivos = 0;
                addLogEntry('🏛️ ' + player.name + ' entró en RETENCIÓN MUNICIPAL');
                finalizarTurnoAutomatico(900);
            } else {
                // Si ya está en la cárcel, mostrar opciones
                mostrarOpcionesCarcel(player);
            }
            break;
        case "MIRADOR DEL MEDITERRÁNEO":
            addLogEntry('🌅 ' + player.name + ' descansa en el MIRADOR DEL MEDITERRÁNEO');
            finalizarTurnoAutomatico(800);
            break;
        case "VE A RETENCIÓN MUNICIPAL":
            player.inJail = true;
            player.jailTurns = 0;
            player.position = 10;
            debeSeguitTirando = false;
            doblesConsecutivos = 0;
            addLogEntry('🏛️ ' + player.name + ' fue enviado a RETENCIÓN MUNICIPAL');
            updatePlayerPieces();
            finalizarTurnoAutomatico(900);
            break;
        default:
            addLogEntry('📍 ' + player.name + ' está en ' + cellData.name);
            finalizarTurnoAutomatico(800);
    }
}

function mostrarPopupCarta(cardType, playerId) {
    var positiveDeckName = THEME.terms ? THEME.terms.deckPositiveName : 'MENTE ALFA';
    var esPositiva = cardType === positiveDeckName;
    var cards = esPositiva ? menteAlfaCards : realidadSistemaCards;
    var randomCard = cards[Math.floor(Math.random() * cards.length)];
    var cardDisplay = document.getElementById('popup-carta');
    var cardVisual = document.getElementById('popup-carta-visual');
    var t = document.getElementById('popup-carta-titulo');
    var txt = document.getElementById('popup-carta-texto');
    t.textContent = cardType;
    txt.textContent = randomCard;
    cardVisual.className = 'carta-visual ' + (esPositiva ? 'mentealfa' : 'realidad');
    cardDisplay.style.display = 'flex';
    cartaPendiente = randomCard;
    tipoCartaPendiente = cardType;
    jugadorCartaPendiente = playerId;
    // Bloquear botones de acción
    document.getElementById('roll-btn').disabled = true;
    // (Opcional: deshabilitar otros botones si lo deseas)
}

function mostrarCartaMazo(tipoMazo) {
    // Los mazos son decorativos: solo se roba al caer en la casilla.
    // Antes clicar el mazo robaba cartas gratis en cualquier momento.
    addLogEntry('ℹ️ Las cartas se roban al caer en la casilla del mazo');
}

function aceptarCartaPopup() {
    if (cartaPendiente && tipoCartaPendiente && jugadorCartaPendiente) {
        addLogEntry('🃏 ' + players[jugadorCartaPendiente-1].name + ' robó carta: ' + tipoCartaPendiente);
        var cardText = cartaPendiente;
        var cardType = tipoCartaPendiente;
        var playerId = jugadorCartaPendiente;
        // Limpiar antes de cerrar para que cerrarPopupCarta no reentre
        cartaPendiente = null;
        tipoCartaPendiente = null;
        jugadorCartaPendiente = null;
        cerrarPopupCarta();
        aplicarEfectoCarta(cardText, cardType, playerId);
        return;
    }
    cartaPendiente = null;
    tipoCartaPendiente = null;
    jugadorCartaPendiente = null;
    cerrarPopupCarta();
    finalizarTurnoAutomatico(800);
}

function cerrarPopupCarta() {
    document.getElementById('popup-carta').style.display = 'none';
    // Cerrar con la X equivale a aceptar: antes dejaba la carta pendiente
    // y el turno colgado (sobre todo con dobles)
    if (cartaPendiente && jugadorCartaPendiente) {
        aceptarCartaPopup();
    }
}


// ===== EFECTOS DE CARTAS DEL TEMA ACTUAL (theme-config.js) =====
// El motor antiguo buscaba textos de otro tema; este manejador reconoce
// las cartas de BRISA DEL MAR / LEVANTE Y OBRAS tal como están escritas.

function finalizarCarta(opciones) {
    updatePlayerDisplay();
    // Sincronizar el efecto ya aplicado: si hay dobles o la carta se usó
    // antes de tirar, el turno no pasa y sin esto el efecto (control de
    // turnos, protección, dinero) no llegaba al otro cliente hasta la
    // siguiente acción y se perdía al recargar
    if (typeof window.sincronizarAccionLocal === 'function') {
        window.sincronizarAccionLocal();
    }
    if (opciones && opciones.noFinalizarTurno) return;
    finalizarTurnoAutomatico(800);
}

function cobrarBancoCarta(player, cantidad) {
    if (cantidad <= 0) return;
    player.money += cantidad;
    addLogEntry('💰 ' + player.name + ' cobró €' + cantidad);
    pagarDeudas(player.id);
}

function pagarBancoCarta(player, cantidad, concepto) {
    if (cantidad <= 0) return;
    var pagado = Math.min(cantidad, player.money);
    player.money -= pagado;
    addLogEntry('💸 ' + player.name + ' pagó €' + pagado + (concepto ? ' (' + concepto + ')' : ''));
    if (pagado < cantidad) {
        // Igual que alquiler e impuesto: deuda + contador de bancarrota
        if (!registrarBancarrota(player, 0)) {
            crearDeuda(player.id, 0, cantidad - pagado, concepto || 'Carta');
        }
    }
}

function cobrarDeCadaJugadorCarta(player, cantidad) {
    var total = 0;
    players.forEach(function(otro) {
        if (otro.id !== player.id && !otro.bankrupt) {
            var pago = Math.min(cantidad, otro.money);
            otro.money -= pago;
            player.money += pago;
            total += pago;
            if (pago < cantidad && !registrarBancarrota(otro, player.id)) {
                crearDeuda(otro.id, player.id, cantidad - pago, 'Carta');
            }
        }
    });
    addLogEntry('💰 ' + player.name + ' cobró €' + total + ' de los demás jugadores');
    pagarDeudas(player.id);
}

function pagarACadaJugadorCarta(player, cantidad) {
    var primerAcreedorImpagado = null;
    var impagos = [];
    players.forEach(function(otro) {
        if (otro.id !== player.id && !otro.bankrupt) {
            var pago = Math.min(cantidad, player.money);
            player.money -= pago;
            otro.money += pago;
            if (pago < cantidad) {
                if (primerAcreedorImpagado === null) primerAcreedorImpagado = otro.id;
                impagos.push({ acreedor: otro.id, cantidad: cantidad - pago });
            }
        }
    });
    if (impagos.length && !registrarBancarrota(player, primerAcreedorImpagado)) {
        impagos.forEach(function(impago) {
            crearDeuda(player.id, impago.acreedor, impago.cantidad, 'Carta');
        });
    }
    addLogEntry('💸 ' + player.name + ' pagó €' + cantidad + ' a cada jugador');
}

function valorEnTablero(posicion, jugadorId) {
    var cellData = boardCells[posicion];
    if (!cellData) return 0;
    return cellData.fractional
        ? valorPropiedadParaJugador(cellData, jugadorId)
        : (cellData.price || 0);
}

function propiedadExtremaDe(jugadorId, laMasCara) {
    var player = players[jugadorId - 1];
    if (!player || !player.properties.length) return null;
    var mejor = null;
    player.properties.forEach(function(pos) {
        var valor = valorEnTablero(pos, jugadorId);
        if (mejor === null ||
            (laMasCara && valor > mejor.valor) ||
            (!laMasCara && valor < mejor.valor)) {
            mejor = { posicion: pos, valor: valor };
        }
    });
    return mejor ? mejor.posicion : null;
}

// Transfiere una propiedad (o participación) entre jugadores o a la banca
function transferirPropiedadDirecta(desdeId, haciaId, posicion, opciones) {
    var cellData = boardCells[posicion];
    if (!cellData) return false;
    // La inmunidad no bloquea un intercambio voluntario acordado
    if (desdeId && !(opciones && opciones.voluntario) &&
            players[desdeId - 1].inmunePerderPropiedades > 0 && haciaId !== desdeId) {
        addLogEntry('🛡️ ' + players[desdeId - 1].name + ' es inmune a perder propiedades');
        return false;
    }
    if (desdeId) {
        var desde = players[desdeId - 1];
        desde.properties = (Array.isArray(desde.properties) ? desde.properties : [])
            .filter(function(p) { return p !== posicion; });
    }
    if (cellData.fractional) {
        var participaciones = getParticipaciones(cellData);
        var porcentaje = desdeId ? (Number(participaciones[desdeId]) || 0) : 0;
        if (desdeId) delete participaciones[desdeId];
        if (haciaId && porcentaje > 0) {
            participaciones[haciaId] = (Number(participaciones[haciaId]) || 0) + porcentaje;
        }
        recalcularOwnerFraccionada(cellData);
        if (!cellData.owner) cellData.constructions = 0;
    } else {
        cellData.owner = haciaId || null;
        if (!haciaId) cellData.constructions = 0;
    }
    if (haciaId) {
        var hacia = players[haciaId - 1];
        if (!Array.isArray(hacia.properties)) hacia.properties = [];
        if (hacia.properties.indexOf(posicion) === -1) hacia.properties.push(posicion);
    }
    updateCellDisplay(posicion);
    return true;
}

function perderPropiedadesEnCadena(player, cantidad, opciones, alTerminar) {
    if (cantidad <= 0) { if (alTerminar) alTerminar(); else finalizarCarta(opciones); return; }
    if (player.inmunePerderPropiedades > 0) {
        addLogEntry('🛡️ ' + player.name + ' es inmune a perder propiedades');
        if (alTerminar) alTerminar(); else finalizarCarta(opciones);
        return;
    }
    procesarPerderPropiedad(player.id, function() {
        perderPropiedadesEnCadena(player, cantidad - 1, opciones, alTerminar);
    });
}

function robarPropiedadesEnCadena(player, cantidad, opciones, alTerminar) {
    if (cantidad <= 0) { if (alTerminar) alTerminar(); else finalizarCarta(opciones); return; }
    procesarRobarPropiedad(player.id, function() {
        robarPropiedadesEnCadena(player, cantidad - 1, opciones, alTerminar);
    });
}

function construirGratisEnCadena(player, cantidad, opciones, alTerminar) {
    if (cantidad <= 0) { if (alTerminar) alTerminar(); else finalizarCarta(opciones); return; }
    var opcionesPropiedades = (player.properties || [])
        .filter(function(pos) {
            var cellData = boardCells[pos];
            return cellData.type === 'property' && (cellData.constructions || 0) < 4 &&
                (!cellData.fractional || getParticipaciones(cellData)[player.id] === 100);
        })
        .map(function(pos) {
            return { id: pos, nombre: boardCells[pos].name, icono: '🏗️',
                     zona: boardCells[pos].zone, tipo: 'propiedad' };
        });
    if (!opcionesPropiedades.length) {
        addLogEntry('❌ ' + player.name + ' no tiene propiedades donde construir gratis');
        if (alTerminar) alTerminar(); else finalizarCarta(opciones);
        return;
    }
    mostrarPopupSeleccion('CONSTRUCCIÓN GRATIS', 'Elige dónde construir la mejora gratis',
        opcionesPropiedades, function(seleccionada) {
            var cellData = boardCells[seleccionada.id];
            var tipo = (cellData.constructions || 0) === 3 ? 'hotel' : 'casa';
            if (verificarLimiteConstrucciones(tipo)) {
                usarConstruccion(tipo);
                cellData.constructions++;
                addLogEntry('🏗️ ' + player.name + ' construyó gratis en ' + cellData.name);
                updateCellDisplay(seleccionada.id);
            } else {
                addLogEntry('❌ No quedan construcciones disponibles');
            }
            construirGratisEnCadena(player, cantidad - 1, opciones, alTerminar);
        });
}

// Selección de compra por carta: sin dueño (descuento) o de otro jugador
function seleccionarCompraCarta(player, descuento, soloDeOtros, opciones) {
    var candidatos = [];
    boardCells.forEach(function(cellData, pos) {
        if (cellData.type !== 'property' && cellData.type !== 'digital-station') return;
        if (soloDeOtros) {
            if (!cellData.owner || cellData.owner === player.id || cellData.fractional) return;
        } else if (cellData.owner || (cellData.fractional &&
                Object.keys(getParticipaciones(cellData)).length > 0)) {
            return;
        }
        candidatos.push({
            id: pos, nombre: cellData.name, icono: '🏠', zona: cellData.zone,
            precio: Math.round(cellData.price * (1 - descuento)), tipo: 'propiedad'
        });
    });
    if (!candidatos.length) {
        addLogEntry('❌ No hay propiedades disponibles para esta carta');
        finalizarCarta(opciones);
        return;
    }
    mostrarPopupSeleccion('COMPRAR PROPIEDAD', 'Elige la propiedad',
        candidatos, function(seleccionada) {
            var cellData = boardCells[seleccionada.id];
            var precio = Math.round(cellData.price * (1 - descuento));
            if (player.money < precio) {
                addLogEntry('❌ ' + player.name + ' no tiene €' + precio + ' para ' + cellData.name);
                finalizarCarta(opciones);
                return;
            }
            player.money -= precio;
            if (soloDeOtros && cellData.owner) {
                players[cellData.owner - 1].money += precio;
                transferirPropiedadDirecta(cellData.owner, player.id, seleccionada.id);
            } else if (cellData.fractional) {
                cellData.shareOwners = {};
                cellData.shareOwners[player.id] = 100;
                cellData.owner = player.id;
                if (player.properties.indexOf(seleccionada.id) === -1) {
                    player.properties.push(seleccionada.id);
                }
                updateCellDisplay(seleccionada.id);
            } else {
                cellData.owner = player.id;
                cellData.constructions = 0;
                if (player.properties.indexOf(seleccionada.id) === -1) {
                    player.properties.push(seleccionada.id);
                }
                updateCellDisplay(seleccionada.id);
            }
            addLogEntry('🏠 ' + player.name + ' compró ' + cellData.name + ' por €' + precio);
            if (cellData.zone) verificarMonopolio(cellData.zone, player.id);
            checkWinCondition();
            finalizarCarta(opciones);
        });
}

function irACasillaCarta(player, posicion) {
    var pasos = (posicion - player.position + boardCells.length) % boardCells.length;
    if (pasos === 0) {
        handleLanding(player.id, posicion);
    } else {
        movePlayer(player.id, pasos);
    }
}

function aplicarEfectoCartaTema(cardText, cardType, playerId, opciones) {
    var player = players[playerId - 1];
    var texto = cardText;
    var m;

    // --- Cartas guardables al usarlas ---
    if (texto.indexOf('Bono de movilidad') !== -1) {
        player.inJail = false;
        player.jailTurns = 0;
        addLogEntry('🚌 ' + player.name + ' salió de Retención Municipal con el bono');
        finalizarCarta(opciones);
        return;
    }
    if (texto.indexOf('Seguro comercial') !== -1 || texto.indexOf('Fondo de contingencia') !== -1) {
        var protecciones = texto.indexOf('Fondo de contingencia') !== -1 ? 2 : 1;
        cobrarBancoCarta(player, protecciones === 2 ? 600 : 400);
        if (!proteccionesActivas[playerId]) {
            proteccionesActivas[playerId] = { tipo: 'negativas', cantidad: 0 };
        }
        proteccionesActivas[playerId].cantidad += protecciones;
        addLogEntry('🛡️ ' + player.name + ' tiene protección contra ' +
            proteccionesActivas[playerId].cantidad + ' carta(s) negativa(s)');
        finalizarCarta(opciones);
        return;
    }
    if (texto.indexOf('Llave de la ciudad') !== -1) {
        cobrarBancoCarta(player, 500);
        procesarRobarCartaEspecial(playerId, function() { finalizarCarta(opciones); });
        return;
    }

    // --- Especiales con selección o lógica propia ---
    if (texto.indexOf('Oferta de compra') !== -1) {
        mostrarPopupSeleccion('OFERTA DE COMPRA', 'Elige una opción', [
            { id: 'aceptar', nombre: 'Cobrar €1200 y perder 2 propiedades', icono: '💰', tipo: 'opcion' },
            { id: 'rechazar', nombre: 'Rechazar y pagar €200', icono: '🚫', tipo: 'opcion' }
        ], function(seleccionada) {
            if (seleccionada.id === 'aceptar') {
                cobrarBancoCarta(player, 1200);
                perderPropiedadesEnCadena(player, 2, opciones);
            } else {
                pagarBancoCarta(player, 200, 'Oferta rechazada');
                finalizarCarta(opciones);
            }
        });
        return;
    }
    if (texto.indexOf('Video viral') !== -1) {
        var masCaraLibre = null;
        boardCells.forEach(function(cellData, pos) {
            if (cellData.type === 'property' && !cellData.owner &&
                !(cellData.fractional && Object.keys(getParticipaciones(cellData)).length) &&
                (!masCaraLibre || cellData.price > boardCells[masCaraLibre].price)) {
                masCaraLibre = pos;
            }
        });
        if (masCaraLibre === null) { finalizarCarta(opciones); return; }
        player.position = masCaraLibre;
        updatePlayerPieces();
        var precioMitad = Math.round(boardCells[masCaraLibre].price / 2);
        if (player.money >= precioMitad) {
            player.money -= precioMitad;
            if (boardCells[masCaraLibre].fractional) {
                boardCells[masCaraLibre].shareOwners = {};
                boardCells[masCaraLibre].shareOwners[playerId] = 100;
            }
            boardCells[masCaraLibre].owner = playerId;
            if (player.properties.indexOf(masCaraLibre) === -1) player.properties.push(masCaraLibre);
            updateCellDisplay(masCaraLibre);
            addLogEntry('🎥 ' + player.name + ' compró ' + boardCells[masCaraLibre].name +
                ' con 50% de descuento por €' + precioMitad);
            checkWinCondition();
        } else {
            addLogEntry('❌ ' + player.name + ' no puede pagar €' + precioMitad);
        }
        finalizarCarta(opciones);
        return;
    }
    if (texto.indexOf('Campaña turística exitosa') !== -1) {
        cobrarBancoCarta(player, 600);
        seleccionarCompraCarta(player, 0, true, opciones);
        return;
    }
    if (texto.indexOf('Oportunidad de inversión') !== -1) {
        seleccionarCompraCarta(player, 0.5, false, opciones);
        return;
    }
    if (texto.indexOf('Festival local') !== -1) {
        for (var paso = 1; paso <= boardCells.length; paso++) {
            var posLibre = (player.position + paso) % boardCells.length;
            var celdaLibre = boardCells[posLibre];
            if ((celdaLibre.type === 'property' || celdaLibre.type === 'digital-station') &&
                !celdaLibre.owner &&
                !(celdaLibre.fractional && Object.keys(getParticipaciones(celdaLibre)).length)) {
                player.position = posLibre;
                updatePlayerPieces();
                if (celdaLibre.fractional) {
                    celdaLibre.shareOwners = {};
                    celdaLibre.shareOwners[playerId] = 100;
                }
                celdaLibre.owner = playerId;
                if (player.properties.indexOf(posLibre) === -1) player.properties.push(posLibre);
                updateCellDisplay(posLibre);
                addLogEntry('🔥 ' + player.name + ' se quedó gratis ' + celdaLibre.name);
                checkWinCondition();
                break;
            }
        }
        finalizarCarta(opciones);
        return;
    }
    if (texto.indexOf('Postal de la Costa del Sol') !== -1) {
        cobrarBancoCarta(player, 600);
        var otrosPosicion = players.filter(function(p) { return p.id !== playerId && !p.bankrupt; })
            .map(function(p) { return { id: p.id, nombre: p.name, icono: '👤', tipo: 'jugador' }; });
        if (!otrosPosicion.length) { finalizarCarta(opciones); return; }
        mostrarPopupSeleccion('INTERCAMBIAR POSICIONES', 'Elige con quién intercambiar',
            otrosPosicion, function(seleccionado) {
                var otro = players[seleccionado.id - 1];
                var posTemporal = player.position;
                player.position = otro.position;
                otro.position = posTemporal;
                updatePlayerPieces();
                addLogEntry('🌴 ' + player.name + ' intercambió posiciones con ' + otro.name);
                finalizarCarta(opciones);
            });
        return;
    }
    if (texto.indexOf('Atajo por el Arroyo') !== -1) {
        cobrarBancoCarta(player, 500);
        var casillas = boardCells.map(function(cellData, pos) {
            return { id: pos, nombre: cellData.name, icono: '🎯', zona: cellData.zone, tipo: 'casilla' };
        });
        mostrarPopupSeleccion('ATAJO', 'Elige la casilla destino', casillas, function(seleccionada) {
            irACasillaCarta(player, seleccionada.id);
        });
        return;
    }
    if (texto.indexOf('Ruta panorámica') !== -1) {
        cobrarBancoCarta(player, 500);
        var posMasCara = 0;
        boardCells.forEach(function(cellData, pos) {
            if ((cellData.price || 0) > (boardCells[posMasCara].price || 0)) posMasCara = pos;
        });
        irACasillaCarta(player, posMasCara);
        return;
    }
    if (texto.indexOf('Cercanías sin retrasos') !== -1) {
        var d1 = Math.floor(Math.random() * 6) + 1;
        var d2 = Math.floor(Math.random() * 6) + 1;
        var d3 = Math.floor(Math.random() * 6) + 1;
        addLogEntry('🚆 ' + player.name + ' tiró 3 dados: ' + d1 + '+' + d2 + '+' + d3 +
            ' = ' + (d1 + d2 + d3));
        movePlayer(playerId, d1 + d2 + d3);
        return;
    }
    if (texto.indexOf('Regata en Puerto Marina') !== -1) {
        cobrarBancoCarta(player, 400);
        addLogEntry('⛵ ' + player.name + ' roba otra carta');
        setTimeout(function() { mostrarPopupCarta(cardType, playerId); }, 600);
        updatePlayerDisplay();
        return;
    }
    if (texto.indexOf('Premio Costa del Sol') !== -1 ||
        texto.indexOf('Operación urbanística') !== -1) {
        players.forEach(function(otro) {
            if (otro.id === playerId || otro.bankrupt) return;
            var posRobada = propiedadExtremaDe(otro.id, false);
            if (posRobada !== null && transferirPropiedadDirecta(otro.id, playerId, posRobada)) {
                addLogEntry('🏆 ' + player.name + ' robó ' + boardCells[posRobada].name + ' a ' + otro.name);
            }
            if (texto.indexOf('Premio Costa del Sol') !== -1) {
                var guardadasOtro = cartasEspecialesGuardadas[otro.id] || [];
                if (guardadasOtro.length) {
                    if (!cartasEspecialesGuardadas[playerId]) cartasEspecialesGuardadas[playerId] = [];
                    cartasEspecialesGuardadas[playerId].push(guardadasOtro.shift());
                    addLogEntry('🃏 ' + player.name + ' robó una carta guardada a ' + otro.name);
                }
            }
        });
        if (texto.indexOf('Operación urbanística') !== -1) {
            player.inJail = true;
            player.jailTurns = 0;
            player.position = 10;
            player.pierdeTurnos = (player.pierdeTurnos || 0) + 1;
            debeSeguitTirando = false;
            doblesConsecutivos = 0;
            updatePlayerPieces();
            addLogEntry('🏛️ ' + player.name + ' va a Retención Municipal por 2 turnos');
        }
        checkWinCondition();
        finalizarCarta(opciones);
        return;
    }
    if (texto.indexOf('Distinción local') !== -1) {
        var victimaValiosa = null;
        players.forEach(function(otro) {
            if (otro.id === playerId || otro.bankrupt) return;
            var pos = propiedadExtremaDe(otro.id, true);
            if (pos !== null && (!victimaValiosa ||
                valorEnTablero(pos, otro.id) > valorEnTablero(victimaValiosa.pos, victimaValiosa.id))) {
                victimaValiosa = { id: otro.id, pos: pos };
            }
        });
        if (victimaValiosa && transferirPropiedadDirecta(victimaValiosa.id, playerId, victimaValiosa.pos)) {
            addLogEntry('👑 ' + player.name + ' robó ' + boardCells[victimaValiosa.pos].name);
        }
        cobrarBancoCarta(player, 300);
        checkWinCondition();
        finalizarCarta(opciones);
        return;
    }
    if (texto.indexOf('Cambio de imagen fallido') !== -1) {
        pagarBancoCarta(player, 600, 'Cambio de imagen');
        var miMasCara = propiedadExtremaDe(playerId, true);
        var ajenaMasBarata = null;
        players.forEach(function(otro) {
            if (otro.id === playerId || otro.bankrupt) return;
            var pos = propiedadExtremaDe(otro.id, false);
            if (pos !== null && (!ajenaMasBarata ||
                valorEnTablero(pos, otro.id) < valorEnTablero(ajenaMasBarata.pos, ajenaMasBarata.id))) {
                ajenaMasBarata = { id: otro.id, pos: pos };
            }
        });
        if (miMasCara !== null && ajenaMasBarata) {
            transferirPropiedadDirecta(playerId, ajenaMasBarata.id, miMasCara);
            transferirPropiedadDirecta(ajenaMasBarata.id, playerId, ajenaMasBarata.pos);
            addLogEntry('🔄 ' + player.name + ' intercambió ' + boardCells[miMasCara].name +
                ' por ' + boardCells[ajenaMasBarata.pos].name);
        }
        finalizarCarta(opciones);
        return;
    }
    if (texto.indexOf('Contrato desfavorable') !== -1) {
        pagarBancoCarta(player, 600, 'Contrato desfavorable');
        var miMasBarata = propiedadExtremaDe(playerId, false);
        var receptores = players.filter(function(p) { return p.id !== playerId && !p.bankrupt; })
            .map(function(p) { return { id: p.id, nombre: p.name, icono: '👤', tipo: 'jugador' }; });
        if (miMasBarata === null || !receptores.length) { finalizarCarta(opciones); return; }
        mostrarPopupSeleccion('DAR PROPIEDAD', 'Elige a quién dar ' + boardCells[miMasBarata].name,
            receptores, function(seleccionado) {
                transferirPropiedadDirecta(playerId, seleccionado.id, miMasBarata);
                addLogEntry('🤝 ' + player.name + ' dio ' + boardCells[miMasBarata].name +
                    ' a ' + players[seleccionado.id - 1].name);
                finalizarCarta(opciones);
            });
        return;
    }
    if (texto.indexOf('Concesión excepcional') !== -1 ||
        texto.indexOf('Convenio turístico') !== -1) {
        // Control de turnos ajenos: durante el/los próximo(s) turno(s) del
        // objetivo decides tú en su lugar (dados, compras, pagos, cárcel).
        // Convenio = 1 turno (cobra €800); Concesión = 2 turnos (paga €2000).
        // Se elige objetivo antes de cobrar/pagar: si no hay nadie elegible
        // no se cobra ni se paga nada.
        var esConcesion = texto.indexOf('Concesión excepcional') !== -1;
        var turnosControl = esConcesion ? 2 : 1;
        var elegiblesControl = players.filter(function(p) {
            return p.id !== playerId && !p.bankrupt &&
                !(controlTurnos && controlTurnos.turnosRestantes > 0 &&
                  controlTurnos.objetivoId === p.id);
        }).map(function(p) {
            return { id: p.id, nombre: p.name, icono: '🎮', tipo: 'jugador' };
        });
        if (!elegiblesControl.length) {
            addLogEntry('ℹ️ No hay ningún jugador al que controlar ahora');
            finalizarCarta(opciones);
            return;
        }
        mostrarPopupSeleccion('CONTROL DE TURNOS',
            'Elige de quién controlas los próximos ' + turnosControl + ' turno(s)',
            elegiblesControl, function(seleccionado) {
                if (esConcesion) {
                    pagarBancoCarta(player, 2000, 'Concesión excepcional');
                } else {
                    cobrarBancoCarta(player, 800);
                }
                controlTurnos = {
                    controladorId: playerId,
                    objetivoId: seleccionado.id,
                    turnosRestantes: turnosControl,
                    version: ((controlTurnos && controlTurnos.version) || 0) + 1,
                    creadoEn: Date.now()
                };
                addLogEntry('🎮 ' + player.name + ' controlará los próximos ' +
                    turnosControl + ' turno(s) de ' +
                    players[seleccionado.id - 1].name);
                finalizarCarta(opciones);
            });
        return;
    }

    // --- Parser compositivo para el resto de cartas ---
    var movimiento = null; // {tipo:'avanza'|'retrocede', pasos}
    var perderProps = 0;
    var robarProps = 0;
    var construirGratis = 0;

    if ((m = texto.match(/cobra €(\d+) de cada jugador/i))) {
        cobrarDeCadaJugadorCarta(player, parseInt(m[1]));
    } else if ((m = texto.match(/todos los jugadores te pagan €(\d+)/i))) {
        cobrarDeCadaJugadorCarta(player, parseInt(m[1]));
    } else if ((m = texto.match(/cobra €(\d+) por cada propiedad/i))) {
        cobrarBancoCarta(player, parseInt(m[1]) * (player.properties || []).length);
    } else if ((m = texto.match(/cobra €(\d+) por cada jugador/i))) {
        cobrarBancoCarta(player, parseInt(m[1]) * players.filter(function(p) { return !p.bankrupt; }).length);
    } else if ((m = texto.match(/cobra €(\d+)/i))) {
        cobrarBancoCarta(player, parseInt(m[1]));
        var extraCada = texto.match(/todos los jugadores te pagan €(\d+)/i);
        if (extraCada) cobrarDeCadaJugadorCarta(player, parseInt(extraCada[1]));
    }
    if ((m = texto.match(/todos los jugadores cobran €(\d+)/i))) {
        players.forEach(function(p) { if (!p.bankrupt) p.money += parseInt(m[1]); });
        addLogEntry('📝 Todos los jugadores cobraron €' + m[1]);
    }
    if ((m = texto.match(/todos los jugadores te roban €(\d+)/i))) {
        pagarACadaJugadorCarta(player, parseInt(m[1]));
    } else if ((m = texto.match(/(?:paga|da) €(\d+) a cada jugador/i))) {
        pagarACadaJugadorCarta(player, parseInt(m[1]));
    }
    if ((m = texto.match(/(?:paga|pierdes|pierde) €(\d+)/i)) &&
        !/^\s*a cada jugador/i.test(texto.slice(m.index + m[0].length))) {
        pagarBancoCarta(player, parseInt(m[1]), 'Carta');
    } else if (/pierde \d+ propiedad/i.test(texto) &&
        (m = texto.match(/y €(\d+)/i))) {
        // «Pierde 1 propiedad y €400»
        pagarBancoCarta(player, parseInt(m[1]), 'Carta');
    }
    if ((m = texto.match(/avanza (\d+) casillas/i))) {
        movimiento = { tipo: 'avanza', pasos: parseInt(m[1]) };
    }
    if ((m = texto.match(/retrocede (\d+) casillas/i))) {
        movimiento = { tipo: 'retrocede', pasos: parseInt(m[1]) };
    }
    if (/repite turno/i.test(texto)) {
        debeSeguitTirando = true;
        addLogEntry('🔄 ' + player.name + ' repite turno');
    }
    if ((m = texto.match(/pierdes (\d+) turnos/i))) {
        player.pierdeTurnos = (player.pierdeTurnos || 0) + parseInt(m[1]);
        debeSeguitTirando = false;
        addLogEntry('⏸️ ' + player.name + ' perderá ' + m[1] + ' turno(s)');
    } else if (/pierdes turno|pierde turno/i.test(texto)) {
        player.pierdeTurnos = (player.pierdeTurnos || 0) + 1;
        debeSeguitTirando = false;
        addLogEntry('⏸️ ' + player.name + ' perderá el próximo turno');
    }
    if (/no puedes tirar dados el próximo turno/i.test(texto)) {
        player.pierdeTurnos = (player.pierdeTurnos || 0) + 1;
    }
    if ((m = texto.match(/no puedes cobrar alquileres por (\d+) turnos/i))) {
        player.sinCobrarAlquilerTurnos = parseInt(m[1]);
        addLogEntry('🚫 ' + player.name + ' no cobrará alquileres por ' + m[1] + ' turnos');
    }
    if (/inmune a la siguiente carta negativa/i.test(texto)) {
        if (!proteccionesActivas[playerId]) {
            proteccionesActivas[playerId] = { tipo: 'negativas', cantidad: 0 };
        }
        proteccionesActivas[playerId].cantidad++;
        addLogEntry('🛡️ ' + player.name + ' es inmune a la siguiente carta negativa');
    }
    if ((m = texto.match(/inmune a perder propiedades por (\d+) turnos/i))) {
        player.inmunePerderPropiedades = parseInt(m[1]);
        addLogEntry('🛡️ ' + player.name + ' es inmune a perder propiedades por ' + m[1] + ' turnos');
    }
    if (/duplica el alquiler de todas tus propiedades por 3 turnos/i.test(texto)) {
        player.turnosAlquilerDoble = 3;
        addLogEntry('🏗️ ' + player.name + ' duplica alquileres por 3 turnos');
    }
    if (/duplica el valor de construcción/i.test(texto)) {
        player.bonoConstruccionDoble = true;
        addLogEntry('📅 ' + player.name + ' duplica el alquiler de sus construcciones');
    }
    if (/todas las construcciones de tus propiedades/i.test(texto)) {
        (player.properties || []).forEach(function(pos) {
            var cellData = boardCells[pos];
            if (cellData.constructions === 4) liberarConstruccion('hotel', 1);
            else if (cellData.constructions > 0) liberarConstruccion('casa', cellData.constructions);
            cellData.constructions = 0;
            updateCellDisplay(pos);
        });
        addLogEntry('🏠 ' + player.name + ' perdió todas sus construcciones');
    }
    if (/todos los jugadores avanzan (\d+) casillas/i.test(texto)) {
        var avanceTodos = parseInt(texto.match(/todos los jugadores avanzan (\d+) casillas/i)[1]);
        players.forEach(function(p) {
            if (p.id !== playerId && !p.bankrupt) {
                p.position = (p.position + avanceTodos) % boardCells.length;
            }
        });
        updatePlayerPieces();
    }
    if (/construye una mentoría gratis/i.test(texto)) construirGratis = 1;
    if (/construye mentorías gratis en 2 propiedades/i.test(texto)) construirGratis = 2;
    if ((m = texto.match(/(?:pierde|pierdes) (\d+) propiedades/i))) {
        perderProps = parseInt(m[1]);
    } else if (/pierde 1 propiedad/i.test(texto)) {
        perderProps = 1;
    }
    if (/pierde la propiedad más valiosa|pierde tu propiedad más valiosa/i.test(texto)) {
        var posValiosa = propiedadExtremaDe(playerId, true);
        if (posValiosa !== null && transferirPropiedadDirecta(playerId, null, posValiosa)) {
            addLogEntry('💔 ' + player.name + ' perdió ' + boardCells[posValiosa].name);
        }
    }
    if ((m = texto.match(/roba (\d+) propiedades/i))) {
        robarProps = parseInt(m[1]);
    } else if (/roba 1 propiedad/i.test(texto)) {
        robarProps = 1;
    }

    // Orden: selecciones primero; el movimiento resuelve su casilla al final
    var continuar = function() {
        if (movimiento && movimiento.tipo === 'avanza') {
            movePlayer(playerId, movimiento.pasos);
        } else if (movimiento && movimiento.tipo === 'retrocede') {
            player.position = (player.position - movimiento.pasos + boardCells.length) % boardCells.length;
            updatePlayerPieces();
            addLogEntry('↩️ ' + player.name + ' retrocedió ' + movimiento.pasos + ' casillas');
            handleLanding(playerId, player.position);
        } else {
            finalizarCarta(opciones);
        }
    };
    if (perderProps > 0) {
        perderPropiedadesEnCadena(player, perderProps, opciones, continuar);
        updatePlayerDisplay();
        return;
    }
    if (robarProps > 0) {
        robarPropiedadesEnCadena(player, robarProps, opciones, continuar);
        updatePlayerDisplay();
        return;
    }
    if (construirGratis > 0) {
        construirGratisEnCadena(player, construirGratis, opciones, continuar);
        updatePlayerDisplay();
        return;
    }
    continuar();
}


function aplicarEfectoCarta(cardText, cardType, playerId, opciones) {
    var player = players[playerId - 1];
    var positiveDeckName = THEME.terms ? THEME.terms.deckPositiveName : 'MENTE ALFA';
    var negativeDeckName = THEME.terms ? THEME.terms.deckNegativeName : 'REALIDAD DEL SISTEMA';
    opciones = opciones || {};

    var esGuardable = cardText.includes('[GUARDABLE]');
    var esCartaDelTema = menteAlfaCards.indexOf(cardText) !== -1 ||
        realidadSistemaCards.indexOf(cardText) !== -1;

    // Guardable al robarla: se guarda sin aplicar efecto ni consumir
    // protección. Al usarla (desdeGuardada) se aplica una sola vez.
    if (esGuardable && !opciones.desdeGuardada) {
        guardarCarta(playerId, cardText, cardType);
        addLogEntry('🃏 ' + player.name + ' guardó una carta para usar después');
        finalizarCarta(opciones);
        return;
    }

    if (esCartaDelTema) {
        if (cardType === 'mente-alfa' || cardType === positiveDeckName) {
            giveFollowers(playerId, 25, 'Carta ' + positiveDeckName);
            playSound('good', 'menteAlfaCard');
        } else {
            playSound('bad', 'realidadCard');
        }
        // Protección: solo ante cartas negativas perjudiciales y no guardables
        var textoMin = cardText.toLowerCase();
        var esPerjudicial = (cardType === negativeDeckName || cardType === 'realidad-sistema') &&
            /paga €|pierdes|pierde |retrocede|da €|te roban|intercambia tu|da tu propiedad/.test(textoMin);
        if (esPerjudicial && proteccionesActivas[playerId] &&
            proteccionesActivas[playerId].cantidad > 0) {
            proteccionesActivas[playerId].cantidad--;
            addLogEntry('🛡️ ' + player.name + ' está protegido contra esta carta negativa (quedan ' +
                proteccionesActivas[playerId].cantidad + ')');
            if (proteccionesActivas[playerId].cantidad <= 0) {
                delete proteccionesActivas[playerId];
            }
            finalizarCarta(opciones);
            return;
        }
        aplicarEfectoCartaTema(cardText, cardType, playerId, opciones);
        return;
    }
    
    // Ganar seguidores por sacar cartas
    if (cardType === 'mente-alfa' || cardType === positiveDeckName) {
        giveFollowers(playerId, 25, 'Carta ' + positiveDeckName);
        playSound('good', 'menteAlfaCard');
    } else if (cardType === 'realidad-sistema' || cardType === negativeDeckName) {
        playSound('bad', 'realidadCard');
    }
    
    // Verificar si es una carta negativa y el jugador tiene protección
    var textoNormalizado = cardText.toLowerCase();
    var esCartaNegativa = cardType === 'realidad' || cardType === negativeDeckName ||
                         textoNormalizado.includes('paga €') || 
                         textoNormalizado.includes('pierde €') || 
                         textoNormalizado.includes('retrocede') ||
                         cardText.includes('Hacienda') ||
                         cardText.includes('cancelan') ||
                         cardText.includes('bloquea') ||
                         cardText.includes('crisis') ||
                         cardText.includes('guerra');
    
    if (esCartaNegativa && proteccionesActivas[playerId] && proteccionesActivas[playerId].cantidad > 0) {
        proteccionesActivas[playerId].cantidad--;
        addLogEntry('🛡️ ' + player.name + ' está protegido contra esta carta negativa (quedan ' + proteccionesActivas[playerId].cantidad + ' protecciones)');
        
        if (proteccionesActivas[playerId].cantidad <= 0) {
            delete proteccionesActivas[playerId];
            addLogEntry('🛡️ ' + player.name + ' ya no tiene más protecciones');
        }
        
        updatePlayerDisplay();
        finalizarTurnoAutomatico(800);
        return; // No aplicar el efecto negativo
    }

    // EFECTOS ESPECÍFICOS DE CARTAS MEJORADAS
    
    // === MENTE ALFA CARDS ===
    if (cardText.includes('Has invertido €997 en un curso')) {
        player.money -= 997;
        movePlayer(playerId, 3);
        player.money += 300;
        addLogEntry('🚀 ' + player.name + ' invirtió €997, avanzó 3 casillas y ganó €300');
        return;
    }
    
    if (cardText.includes('Publicaste tu transformación')) {
        player.money += 400;
        addLogEntry('📱 ' + player.name + ' ganó €400 por patrocinios');
        setTimeout(function() {
            mostrarPopupCarta('MENTE ALFA', playerId);
        }, 1000);
        return;
    }
    
    if (cardText.includes('Tu mentor te dio like')) {
        player.money += 500;
        addLogEntry('👨‍🏫 ' + player.name + ' ganó €500 por credibilidad');
    }
    
    if (cardText.includes('Dices \'soy el mejor\'')) {
        player.money += 200;
        addLogEntry('🪞 ' + player.name + ' ganó €200 por autoestima y repite turno');
        setTimeout(function() {
            turnPhase = 'roll';
            document.getElementById('roll-btn').disabled = false;
            if (typeof window.showExtraRollNotification === 'function') {
                window.showExtraRollNotification(player.name);
            }
        }, 1000);
        return;
    }
    
    if (cardText.includes('Rutina matutina perfecta')) {
        player.money += 350;
        movePlayer(playerId, 2);
        addLogEntry('💪 ' + player.name + ' ganó €350 y avanzó 2 casillas por disciplina');
        return;
    }
    
    if (cardText.includes('Manifiestas abundancia')) {
        var totalCobrado = 0;
        for (var i = 0; i < players.length; i++) {
            if (i !== playerId - 1 && !players[i].bankrupt) {
                var cantidadCobrar = Math.min(100, players[i].money);
                if (cantidadCobrar > 0) {
                    players[i].money -= cantidadCobrar;
                    player.money += cantidadCobrar;
                    totalCobrado += cantidadCobrar;
                }
            }
        }
        addLogEntry('🎯 ' + player.name + ' cobró €' + totalCobrado + ' de otros jugadores por su energía');
    }
    
    if (cardText.includes('Video viral: Avanza hasta la propiedad más cara')) {
        var propiedadMasCara = null;
        var precioMasCaro = 0;
        for (var i = 0; i < boardCells.length; i++) {
            if (boardCells[i].type === 'property' && !boardCells[i].owner && boardCells[i].price > precioMasCaro) {
                propiedadMasCara = i;
                precioMasCaro = boardCells[i].price;
            }
        }
        if (propiedadMasCara !== null) {
            player.position = propiedadMasCara;
            updatePlayerPieces();
            var precioDescuento = Math.floor(precioMasCaro * 0.5);
            if (player.money >= precioDescuento) {
                player.money -= precioDescuento;
                boardCells[propiedadMasCara].owner = playerId;
                player.properties.push(propiedadMasCara);
                addLogEntry('🎥 ' + player.name + ' compró ' + boardCells[propiedadMasCara].name + ' con 50% descuento por €' + precioDescuento);
                updateCellDisplay(propiedadMasCara);
            }
        }
        updatePlayerDisplay();
        finalizarTurnoAutomatico(800);
        return;
    }
    
    if (cardText.includes('Ofreces mentoring de mindset')) {
        var totalCobrado = 0;
        for (var i = 0; i < players.length; i++) {
            if (i !== playerId - 1 && !players[i].bankrupt) {
                var cantidadCobrar = Math.min(500, players[i].money);
                if (cantidadCobrar > 0) {
                    players[i].money -= cantidadCobrar;
                    player.money += cantidadCobrar;
                    totalCobrado += cantidadCobrar;
                }
            }
        }
        addLogEntry('🧑‍🏫 ' + player.name + ' cobró €' + totalCobrado + ' de otros jugadores por mentoring');
    }
    
    if (cardText.includes('Reels virales: Tira 3 dados')) {
        var dice1 = Math.floor(Math.random() * 6) + 1;
        var dice2 = Math.floor(Math.random() * 6) + 1;
        var dice3 = Math.floor(Math.random() * 6) + 1;
        var total = dice1 + dice2 + dice3;
        movePlayer(playerId, total);
        addLogEntry('📱 ' + player.name + ' tiró 3 dados (' + dice1 + '+' + dice2 + '+' + dice3 + '=' + total + ') por reels virales');
        return;
    }
    
    // === REALIDAD DEL SISTEMA CARDS ===
    if (cardText.includes('Hacienda te persigue')) {
        player.money = Math.max(0, player.money - 800);
        player.position = Math.max(0, player.position - 3);
        updatePlayerPieces();
        addLogEntry('🏛️ ' + player.name + ' pagó €800 y retrocedió 3 casillas por Hacienda');
    }
    
    if (cardText.includes('Tu madre te dice que consigas trabajo')) {
        player.money = Math.max(0, player.money - 300);
        addLogEntry('👩 ' + player.name + ' perdió €300 y el turno por crisis existencial');
        debeSeguitTirando = false;
        doblesConsecutivos = 0;
        finalizarTurnoAutomatico(700);
        return;
    }
    
    if (cardText.includes('Te cancelan por comentario antiguo')) {
        player.position = Math.max(0, player.position - 5);
        updatePlayerPieces();
        addLogEntry('🚫 ' + player.name + ' retrocedió 5 casillas y pierde 1 propiedad por cancelación');
        if (player.properties.length > 0) {
            procesarPerderPropiedad(playerId);
        } else {
            finalizarTurnoAutomatico(800);
        }
        return;
    }
    
    if (cardText.includes('Guerra en el coworking')) {
        var totalPago = 400 * (players.length - 1);
        player.money = Math.max(0, player.money - totalPago);
        for (var i = 0; i < players.length; i++) {
            if (i !== playerId - 1 && !players[i].bankrupt) {
                players[i].money += 400;
            }
        }
        addLogEntry('😤 ' + player.name + ' pagó €400 a cada jugador por mal ambiente');
    }
    
    if (cardText.includes('Stripe te bloquea la cuenta')) {
        player.money = Math.max(0, player.money - 1500);
        for (var i = 0; i < players.length; i++) {
            if (i !== playerId - 1 && !players[i].bankrupt) {
                players[i].money += 200;
            }
        }
        addLogEntry('💳 ' + player.name + ' perdió €1500 y dio €200 a cada jugador');
    }
    
    if (cardText.includes('Tu lifestyle es fake')) {
        var totalRobado = 0;
        for (var i = 0; i < players.length; i++) {
            if (i !== playerId - 1 && !players[i].bankrupt) {
                var cantidadRobar = Math.min(150, player.money);
                if (cantidadRobar > 0) {
                    player.money -= cantidadRobar;
                    players[i].money += cantidadRobar;
                    totalRobado += cantidadRobar;
                }
            }
        }
        addLogEntry('😒 ' + player.name + ' perdió €' + totalRobado + ' - cada jugador le robó €150');
    }
    
    if (cardText.includes('Te plagian todo el contenido')) {
        var totalPerdido = 0;
        for (var i = 0; i < players.length; i++) {
            if (i !== playerId - 1 && !players[i].bankrupt) {
                var cantidadCobrar = Math.min(200, player.money);
                if (cantidadCobrar > 0) {
                    player.money -= cantidadCobrar;
                    players[i].money += cantidadCobrar;
                    totalPerdido += cantidadCobrar;
                }
            }
        }
        addLogEntry('📝 ' + player.name + ' perdió €' + totalPerdido + ' - cada jugador cobró €200 por plagiar contenido');
    }
    
    if (cardText.includes('Piratean tus cursos')) {
        player.money = Math.max(0, player.money - 800);
        for (var i = 0; i < players.length; i++) {
            if (i !== playerId - 1 && !players[i].bankrupt) {
                players[i].money += 100;
            }
        }
        addLogEntry('📄 ' + player.name + ' perdió €800 y dio €100 a cada jugador por cursos pirateados');
    }
    
    if (cardText.includes('YouTube te desmonetiza')) {
        player.money = Math.max(0, player.money - 600);
        for (var i = 0; i < players.length; i++) {
            if (i !== playerId - 1 && !players[i].bankrupt) {
                players[i].money += 100;
            }
        }
        addLogEntry('📺 ' + player.name + ' perdió €600 y dio €100 a cada jugador por desmonetización');
    }
    
    if (cardText.includes('Errores ortográficos virales')) {
        for (var i = 0; i < players.length; i++) {
            if (i !== playerId - 1 && !players[i].bankrupt) {
                var cantidadPagar = Math.min(400, player.money);
                if (cantidadPagar > 0) {
                    player.money -= cantidadPagar;
                    players[i].money += cantidadPagar;
                }
            }
        }
        addLogEntry('✏️ ' + player.name + ' pagó €400 a cada jugador por errores ortográficos');
    }
    
    if (cardText.includes('Robas ideas ajenas')) {
        for (var i = 0; i < players.length; i++) {
            if (i !== playerId - 1 && !players[i].bankrupt) {
                var cantidadPagar = Math.min(500, player.money);
                if (cantidadPagar > 0) {
                    player.money -= cantidadPagar;
                    players[i].money += cantidadPagar;
                }
            }
        }
        addLogEntry('🔄 ' + player.name + ' robó 1 propiedad pero pagó €500 a cada jugador por karma');
        procesarRobarPropiedad(playerId);
        return;
    }
    
    // Cartas MENTE ALFA que cobran de otros jugadores
    if (cardText.includes('Evento motivacional')) {
        var totalCobrado = 0;
        for (var i = 0; i < players.length; i++) {
            if (i !== playerId - 1 && !players[i].bankrupt) {
                var cantidadCobrar = Math.min(400, players[i].money);
                if (cantidadCobrar > 0) {
                    players[i].money -= cantidadCobrar;
                    player.money += cantidadCobrar;
                    totalCobrado += cantidadCobrar;
                }
            }
        }
        addLogEntry('🎪 ' + player.name + ' cobró €' + totalCobrado + ' de otros jugadores por evento motivacional');
    }
    
    if (cardText.includes('Conferencia magistral')) {
        var totalCobrado = 0;
        for (var i = 0; i < players.length; i++) {
            if (i !== playerId - 1 && !players[i].bankrupt) {
                var cantidadCobrar = Math.min(300, players[i].money);
                if (cantidadCobrar > 0) {
                    players[i].money -= cantidadCobrar;
                    player.money += cantidadCobrar;
                    totalCobrado += cantidadCobrar;
                }
            }
        }
        movePlayer(playerId, 3);
        addLogEntry('📢 ' + player.name + ' cobró €' + totalCobrado + ' de otros jugadores y avanzó 3 casillas');
        return;
    }
    
    if (cardText.includes('Meditación trascendental')) {
        var gananciaTotal = 100 * players.length;
        player.money += gananciaTotal;
        addLogEntry('🧘 ' + player.name + ' ganó €' + gananciaTotal + ' por meditación y repite turno');
        setTimeout(function() {
            turnPhase = 'roll';
            document.getElementById('roll-btn').disabled = false;
        }, 1000);
        return;
    }

    // EFECTOS GENERALES (para cartas que no tienen efectos específicos arriba)
    
    // Efectos de dinero
    var cobraMatch = cardText.match(/cobra €(\d+)/i);
    if (cobraMatch) {
        var amount = parseInt(cobraMatch[1]);
        player.money += amount;
        addLogEntry('💰 ' + player.name + ' ganó €' + amount);
        
        // Intentar pagar deudas automáticamente
        pagarDeudas(playerId);
    }
    
    var pagaMatch = cardText.match(/paga €(\d+)|pierde €(\d+)/i);
    if (pagaMatch) {
        var amount = parseInt(pagaMatch[1] || pagaMatch[2]);
        player.money = Math.max(0, player.money - amount);
        addLogEntry('💸 ' + player.name + ' perdió €' + amount);
    }

    // Efectos de movimiento
    var avanzaMatch = cardText.match(/avanza (\d+)/i);
    if (avanzaMatch) {
        var steps = parseInt(avanzaMatch[1]);
        movePlayer(playerId, steps);
        return;
    }
    
    var retrocedeMatch = cardText.match(/retrocede (\d+)/i);
    if (retrocedeMatch) {
        var steps = parseInt(retrocedeMatch[1]);
        player.position = Math.max(0, player.position - steps);
        updatePlayerPieces();
        addLogEntry('↩️ ' + player.name + ' retrocedió ' + steps + ' casillas');
    }

    // Efectos de turno
    if (cardText.includes('repite turno') || cardText.includes('Repite turno')) {
        setTimeout(function() {
            turnPhase = 'roll';
            document.getElementById('roll-btn').disabled = false;
            addLogEntry('🔄 ' + player.name + ' puede tirar otra vez');
        }, 1000);
        return;
    }
    
    if (cardText.includes('pierdes turno') || cardText.includes('Pierdes turno')) {
        addLogEntry('⏸️ ' + player.name + ' pierde el siguiente turno');
        nextPlayer();
        return;
    }

    // Efectos de propiedades
    if (cardText.includes('pierde 1 propiedad') || cardText.includes('Pierde 1 propiedad')) {
        procesarPerderPropiedad(playerId);
        return;
    }
    
    if (cardText.includes('roba 1 propiedad') || cardText.includes('Roba 1 propiedad')) {
        procesarRobarPropiedad(playerId);
        return;
    }

    // Efectos de cárcel
    if (cardText.includes('Sal de la cárcel') && player.inJail) {
        player.inJail = false;
        player.jailTurns = 0;
        addLogEntry('🧠 ' + player.name + ' salió de Oscuridad Mental');
    }
    
    if (cardText.includes('ve a la cárcel')) {
        player.inJail = true;
        player.jailTurns = 0;
        player.position = 10; // Posición de OSCURIDAD MENTAL
        updatePlayerPieces();
        addLogEntry('🌑 ' + player.name + ' fue enviado a Oscuridad Mental');
    }

    // EFECTOS ESPECÍFICOS DE CARTAS GUARDABLES
    if (cardText.includes('Encuentras mentor real')) {
        player.money += 600;
        addLogEntry('📚 ' + player.name + ' ganó €600 por encontrar un mentor real');
        // Activar protección contra 2 cartas negativas
        if (!proteccionesActivas[playerId]) {
            proteccionesActivas[playerId] = {tipo: 'negativas', cantidad: 2};
        } else {
            proteccionesActivas[playerId].cantidad += 2;
        }
        addLogEntry('🛡️ ' + player.name + ' tiene protección contra 2 cartas negativas');
    }
    
    if (cardText.includes('Despierta ya')) {
        if (player.inJail) {
            player.inJail = false;
            player.jailTurns = 0;
            addLogEntry('🧠 ' + player.name + ' salió de Oscuridad Mental con claridad mental');
        }
        // Esta carta se puede guardar para usar después
    }
    
    if (cardText.includes('Libro de finanzas te salva')) {
        player.money += 400;
        addLogEntry('📚 ' + player.name + ' ganó €400 por el libro de finanzas');
        // Activar protección contra 1 carta negativa
        if (!proteccionesActivas[playerId]) {
            proteccionesActivas[playerId] = {tipo: 'negativas', cantidad: 1};
        } else {
            proteccionesActivas[playerId].cantidad += 1;
        }
        addLogEntry('🛡️ ' + player.name + ' tiene protección contra 1 carta negativa');
    }
    
    if (cardText.includes('Mentalidad ganadora')) {
        player.money += 500;
        addLogEntry('🗝️ ' + player.name + ' ganó €500 por mentalidad ganadora');
        // Esta carta también permite robar carta especial, se guardará al final
    }

    // Guardable de otro tema: guardar solo al robarla, nunca al usarla
    if (esGuardable && !opciones.desdeGuardada) {
        guardarCarta(playerId, cardText, cardType);
        addLogEntry('🃏 ' + player.name + ' guardó una carta especial para usar después');
    }

    updatePlayerDisplay();
    finalizarTurnoAutomatico(800);
}

function updatePlayerDisplay() {
    var player = players[currentPlayer - 1];
    if (!player) return;
    if (!Array.isArray(player.properties)) player.properties = [];
    var cellName = boardCells[player.position] ? boardCells[player.position].name : 'Desconocida';
    
    // Actualizar estado de botones
    updateButtonStates();
    
    // Extraer el icono del nombre del jugador
    var playerIcon = '';
    var playerNameWithoutIcon = player.name;
    
    // Buscar el primer emoji en el nombre
    var spaceIndex = player.name.indexOf(' ');
    if (spaceIndex > 0) {
        playerIcon = player.name.substring(0, spaceIndex);
        playerNameWithoutIcon = player.name.substring(spaceIndex + 1);
    }
    
    // Si no se encontró un espacio, usar el primer carácter como icono
    if (!playerIcon) {
        playerIcon = player.name.charAt(0);
        playerNameWithoutIcon = player.name.substring(1).trim();
    }
    
    document.getElementById('current-player').innerHTML = 
        '<div class="current-player-header">' +
            '<span class="player-icon-display">' + escapeHtml(playerIcon) + '</span>' +
            '<span class="player-number-display player' + player.id + '">' + player.id + '</span>' +
        '</div>' +
        '<div class="player-name-display">' + escapeHtml(playerNameWithoutIcon) + '</div>' +
        '<div class="player-money-display">€' + player.money + '</div>' +
        '<div class="player-location-display">' + escapeHtml(cellName) + '</div>';
    
    var zonesOwned = {};
    for (var i = 0; i < player.properties.length; i++) {
        var index = player.properties[i];
        var cellData = boardCells[index];
        if (cellData.zone) {
            if (!zonesOwned[cellData.zone]) {
                zonesOwned[cellData.zone] = { count: 0, constructions: 0 };
            }
            zonesOwned[cellData.zone].count++;
            zonesOwned[cellData.zone].constructions += (cellData.constructions || 0);
        }
    }
    
    var zoneInfo = '';
    for (var zone in zonesOwned) {
        var data = zonesOwned[zone];
        zoneInfo += escapeHtml(zone) + ': ' + data.count + '🏠 ' + data.constructions + '🏗️ ';
    }
    
    // Información de protecciones
    var proteccionInfo = '';
    if (proteccionesActivas[player.id] && proteccionesActivas[player.id].cantidad > 0) {
        proteccionInfo = '🛡️ Protección: ' + proteccionesActivas[player.id].cantidad + ' cartas<br>';
    }
    
    // Información de cartas guardadas
    var cartasGuardadasInfo = '';
    if (cartasEspecialesGuardadas[player.id] && cartasEspecialesGuardadas[player.id].length > 0) {
        cartasGuardadasInfo = '🃏 Cartas guardadas: ' + cartasEspecialesGuardadas[player.id].length + '<br>';
    }
    
    // Información de deudas
    var deudasInfo = '';
    if (deudasPendientes[player.id] && deudasPendientes[player.id].length > 0) {
        var totalDeudas = 0;
        for (var i = 0; i < deudasPendientes[player.id].length; i++) {
            totalDeudas += deudasPendientes[player.id][i].cantidad;
        }
        deudasInfo = '💳 Deudas: €' + totalDeudas + '<br>';
    }
    
    // Información de bancarrotas
    var bancarrotasInfo = '';
    if (contadorBancarrotas[player.id] && contadorBancarrotas[player.id] > 0) {
        bancarrotasInfo = '⚠️ Bancarrotas: ' + contadorBancarrotas[player.id] + '/3<br>';
    }
    
    var controlInfo = '';
    if (controlTurnos && controlTurnos.turnosRestantes > 0) {
        var controlador = players[controlTurnos.controladorId - 1];
        var objetivo = players[controlTurnos.objetivoId - 1];
        if (controlador && objetivo) {
            controlInfo = '🎮 ' + escapeHtml(controlador.name) + ' controla ' +
                controlTurnos.turnosRestantes + ' turno(s) de ' +
                escapeHtml(objetivo.name) + '<br>';
        }
    }
    var intercambioInfo = intercambioPendiente()
        ? '🔄 Oferta de intercambio pendiente<br>' : '';

    // Información del rango LLADOS
    var rankInfo = getRankInfo(player.id);
    var rangoInfo = escapeHtml(rankInfo.icon) + ' ' + escapeHtml(rankInfo.name) + '<br>';
    
    // Información de seguidores
    var seguidoresInfo = '📈 Prestigio: ' + player.followers + '<br>';
    
    var titulosHtml = '';
    if (player.properties.length) {
        titulosHtml = '<span class="mis-titulos">' + player.properties.map(function(pos) {
            var cd = boardCells[pos];
            if (!cd) return '';
            var marca = cd.hipotecada ? '🏦'
                : (cd.constructions >= 4 ? '🏨'
                : (cd.constructions > 0 ? '🏠'.repeat(cd.constructions)
                : (cd.fractional
                    ? '🌳' + (getParticipaciones(cd)[player.id] || 0) + '%'
                    : (cd.type === 'digital-station' ? '🚆' : ''))));
            return '<span class="mini-titulo' + (cd.hipotecada ? ' mini-hipotecada' : '') +
                '" title="' + escapeHtml(cd.name) +
                (cd.hipotecada ? ' · Hipotecada' : '') + '">' +
                '<span class="mini-titulo-franja" style="background:' +
                colorZona(cd) + '"></span>' + escapeHtml(cd.name) +
                (marca ? ' ' + marca : '') + '</span>';
        }).join('') + '</span>';
    }

    document.getElementById('player-stats').innerHTML =
        'Propiedades: ' + player.properties.length + '<br>' + titulosHtml +
        'Construcciones: ' + player.constructions + '<br>' +
        (zoneInfo ? 'Zonas: ' + zoneInfo + '<br>' : '') +
        rangoInfo +
        seguidoresInfo +
        proteccionInfo +
        controlInfo +
        intercambioInfo +
        cartasGuardadasInfo +
        deudasInfo +
        bancarrotasInfo +
        'Estado: ' + (player.bankrupt ? '💀 Eliminado' : player.inJail ? '🏛️ Retención municipal' : '✅ Activo');
    
    // Actualizar todas las construcciones con colores de jugador
    updateAllConstructions();
}

function updateButtonStates() {
    if (gameState !== 'playing') return;
    
    var player = players[currentPlayer - 1];
    if (!player) return;
    if (!Array.isArray(player.properties)) player.properties = [];
    var cellData = boardCells[player.position];
    
    // Botón COMPRAR
    var buyBtn = document.getElementById('buy-btn');
    var precioCompra = cellData && cellData.fractional
        ? Math.round(cellData.price * Math.min(cellData.shareSize || 25, porcentajeDisponible(cellData)) / 100)
        : (cellData ? cellData.price : 0);
    var propiedadDisponible = cellData && (!cellData.owner || (cellData.fractional && porcentajeDisponible(cellData) > 0));
    var canBuy = turnPhase === 'action' && cellData && cellData.type === 'property' && propiedadDisponible && player.money >= precioCompra && !player.bankrupt;
    buyBtn.disabled = !canBuy;
    buyBtn.style.opacity = canBuy ? '1' : '0.5';
    
    // Botón CONSTRUIR
    var buildBtn = document.getElementById('build-btn');
    var canBuild = false;
    var tieneControlCompleto = cellData && (!cellData.fractional || getParticipaciones(cellData)[player.id] === 100);
    if (cellData && cellData.type === 'property' && cellData.owner === player.id && cellData.zone && tieneControlCompleto) {
        var zone = zoneData[cellData.zone];
        var currentConstructions = cellData.constructions || 0;
        canBuild = turnPhase === 'action' && currentConstructions < 4 && !cellData.hipotecada && player.money >= zone.mentorCost && !player.bankrupt;
    }
    buildBtn.disabled = !canBuild;
    buildBtn.style.opacity = canBuild ? '1' : '0.5';
    

    
    // Botón PAGAR CÁRCEL
    var jailBtn = document.getElementById('jail-btn');
    var canPayJail = player.inJail && player.money >= 50 && !player.bankrupt;
    jailBtn.disabled = !canPayJail;
    jailBtn.style.opacity = canPayJail ? '1' : '0.5';
    
    // Botón INTERCAMBIAR
    var tradeBtn = document.getElementById('trade-btn');
    var canTrade = !player.bankrupt && (player.properties.length > 0 || player.money > 0);
    // Verificar que hay otros jugadores no bancarrota
    var otherPlayersActive = false;
    for (var i = 0; i < players.length; i++) {
        if (i !== currentPlayer - 1 && !players[i].bankrupt) {
            otherPlayersActive = true;
            break;
        }
    }
    canTrade = canTrade && otherPlayersActive;
    // Intercambio: proponer en mi turno, o reabrir la oferta que me afecta
    var ofertaMeAfecta = ofertaIntercambio &&
        (esActorLocalDe(ofertaIntercambio.de) || esActorLocalDe(ofertaIntercambio.para));
    var puedeIntercambiar = ofertaMeAfecta ||
        (canTrade && esActorLocalDe(currentPlayer) && !intercambioPendiente() &&
         !subastaActiva && !cartaPendiente && !rentaPendiente);
    tradeBtn.disabled = !puedeIntercambiar;
    tradeBtn.style.opacity = puedeIntercambiar ? '1' : '0.5';
    tradeBtn.textContent = ofertaMeAfecta ? '🔄 VER OFERTA' : '🔄 INTERCAMBIAR';
    tradeBtn.title = ofertaMeAfecta
        ? 'Ver la oferta de intercambio pendiente'
        : 'Proponer un intercambio en tu turno';
    
    // Botón PASAR TURNO - siempre disponible cuando no es fase de tirar dados
    var nextBtn = document.getElementById('next-btn');
    var canNext = turnPhase !== 'roll' && !debeSeguitTirando;
    nextBtn.disabled = !canNext;
    nextBtn.style.opacity = canNext ? '1' : '0.5';
    
    // Actualizar texto del botón según el contexto
    if (debeSeguitTirando) {
        nextBtn.textContent = '🎲 DEBES TIRAR';
        nextBtn.disabled = true;
        nextBtn.style.opacity = '0.5';
    } else if (turnPhase === 'roll') {
        nextBtn.textContent = '⏭️ TIRA DADOS PRIMERO';
        nextBtn.disabled = true;
        nextBtn.style.opacity = '0.5';
    } else {
        nextBtn.textContent = '⏭️ PASAR TURNO';
    }
}

function updatePlayerPieces() {
    var pieces = document.querySelectorAll('.player-piece');
    for (var i = 0; i < pieces.length; i++) {
        pieces[i].remove();
    }

    // Agrupar jugadores por posición
    var playersByPosition = {};
    for (var i = 0; i < players.length; i++) {
        var player = players[i];
        if (!player.bankrupt) {
            if (!playersByPosition[player.position]) {
                playersByPosition[player.position] = [];
            }
            playersByPosition[player.position].push(player);
        }
    }

    // Crear fichas con posicionamiento inteligente
    for (var position in playersByPosition) {
        var playersInPosition = playersByPosition[position];
        var cell = document.querySelector('[data-index="' + position + '"]');
        
        if (cell) {
            for (var j = 0; j < playersInPosition.length; j++) {
                var player = playersInPosition[j];
                var piece = document.createElement('div');
                piece.className = 'player-piece player' + player.id + ' pos-' + (j + 1);
                piece.textContent = player.id;
                cell.appendChild(piece);
            }
        }
    }
}

function highlightCurrentPosition() {
    var cells = document.querySelectorAll('.cell');
    for (var i = 0; i < cells.length; i++) {
        cells[i].classList.remove('current-position');
    }
    
    var currentCell = document.querySelector('[data-index="' + players[currentPlayer-1].position + '"]');
    if (currentCell) {
        currentCell.classList.add('current-position');
    }
}

function handleBankruptcy(player) {
    // Bancarrota definitiva a favor de la banca (suministro, deudas,
    // monopolios, ficha y victoria se limpian en la eliminación)
    if (!contadorBancarrotas[player.id]) contadorBancarrotas[player.id] = 0;
    contadorBancarrotas[player.id] = Math.max(contadorBancarrotas[player.id], 3);
    eliminarJugadorPorBancarrotas(player.id, 0);
}

function allPlayersExceptOneBankrupt() {
    var activePlayers = 0;
    for (var i = 0; i < players.length; i++) {
        if (!players[i].bankrupt) activePlayers++;
    }
    return activePlayers <= 1;
}

function checkWinCondition() {
    var activePlayers = [];
    for (var i = 0; i < players.length; i++) {
        if (!players[i].bankrupt) activePlayers.push(players[i]);
    }
    
    if (activePlayers.length === 1) {
        gameState = 'ended';
        addLogEntry('🏆 ¡' + activePlayers[0].name + ' ganó el juego!');
        alert('🎉 ¡' + activePlayers[0].name + ' conquistó Benalmádena!');
        return;
    }
    
    for (var i = 0; i < activePlayers.length; i++) {
        var player = activePlayers[i];
        var hasColomares = false;
        var hasHigueron = false;
        
        for (var j = 0; j < player.properties.length; j++) {
            var index = player.properties[j];
            if (boardCells[index].name === 'CASTILLO DE COLOMARES') hasColomares = true;
            if (boardCells[index].name === 'HIGUERÓN RESORT') hasHigueron = true;
        }
        
        if (hasColomares && hasHigueron) {
            gameState = 'ended';
            addLogEntry('👑 ¡' + player.name + ' ganó con Castillo de Colomares + Higuerón Resort!');
            alert('🌊 ¡' + player.name + ' logró la victoria especial de Arroyo-Poli!');
        }
    }
}

function addLogEntry(message) {
    var log = document.getElementById('game-log');
    var entry = document.createElement('div');
    entry.className = 'log-entry';
    entry.textContent = message;
    log.appendChild(entry);
    log.scrollTop = log.scrollHeight;
}


function initializeProperties() {
    for (var i = 0; i < boardCells.length; i++) {
        if (boardCells[i].type === 'property' || boardCells[i].type === 'digital-station') {
            boardCells[i].owner = null;
            boardCells[i].constructions = 0;
            boardCells[i].hipotecada = false;
            if (boardCells[i].fractional) boardCells[i].shareOwners = {};
        }
    }
    monopoliosActivos = {};
    casasDisponibles = 32;
    hotelesDisponibles = 12;
}

function initBoard() {
    var board = document.getElementById('board');
    board.innerHTML = '';
    var size = 11;
    var totalCells = size * size;
    
    // Mapeo correcto de posiciones visuales a índices del array boardCells
    var positionMap = {};
    var boardCellIdx = 0;
    
    // Fila superior: izquierda a derecha (posiciones lógicas 0-10)
    for (let i = 0; i < size; i++) {
        positionMap[i] = boardCellIdx++;
    }
    
    // Lado derecho: arriba hacia abajo (posiciones lógicas 11-15)
    for (let i = 1; i < size - 1; i++) {
        if (boardCellIdx < boardCells.length) {
            positionMap[i * size + (size - 1)] = boardCellIdx++;
        }
    }
    
    // Fila inferior: derecha a izquierda (posiciones lógicas 16-30)
    for (let i = size - 1; i >= 0; i--) {
        if (boardCellIdx < boardCells.length) {
            positionMap[(size - 1) * size + i] = boardCellIdx++;
        }
    }
    
    // Lado izquierdo: abajo hacia arriba (posiciones lógicas 31-39)
    for (let i = size - 2; i > 0; i--) {
        if (boardCellIdx < boardCells.length) {
            positionMap[i * size] = boardCellIdx++;
        }
    }

    // Crear todas las celdas del grid
    for (let i = 0; i < totalCells; i++) {
        let cellDiv;
        if (positionMap.hasOwnProperty(i)) {
            cellDiv = createCell(positionMap[i]);
        } else {
            cellDiv = document.createElement('div');
            cellDiv.className = 'inner-cell';
        }
        board.appendChild(cellDiv);
    }
    
    // Actualizar construcciones con colores de jugador
    setTimeout(function() {
        updateAllConstructions();
    }, 100);
}

function createCell(index) {
    var cellData = boardCells[index];
    var cell = document.createElement('div');
    cell.className = 'cell ' + (cellData.class || '');
    if (cellData.fractional) {
        cell.classList.add('fractional-property');
    }
    if (cellData.zone) {
        cell.classList.add('zone-' + cellData.zone);
    }
    cell.setAttribute('data-index', index);
    cell.onclick = function() { handleCellClick(index); };
    
    var name = document.createElement('div');
    name.className = 'cell-name';
    name.textContent = cellData.name;
    cell.appendChild(name);
    
    if (cellData.type === 'property') {
        var price = document.createElement('div');
        price.className = 'cell-price';
        price.textContent = cellData.fractional
            ? (cellData.shareSize || 25) + '% · €' + Math.round(cellData.price * (cellData.shareSize || 25) / 100)
            : '€' + cellData.price;
        cell.appendChild(price);
    }
    
    return cell;
}

// FUNCIONES DE SELECCIÓN DE OBJETOS
function mostrarPopupSeleccion(titulo, subtitulo, opciones, callback) {
    var popup = document.getElementById('popup-seleccion');
    var tituloEl = document.getElementById('popup-seleccion-titulo');
    var subtituloEl = document.getElementById('popup-seleccion-subtitulo');
    var opcionesEl = document.getElementById('popup-seleccion-opciones');
    
    tituloEl.textContent = titulo;
    subtituloEl.textContent = subtitulo;
    opcionesEl.innerHTML = '';
    
    callbackSeleccion = callback;
    if (!opciones || opciones.length === 0) {
        addLogEntry('ℹ️ No hay opciones disponibles');
        return;
    }

    // Con una sola opción también se confirma a mano (antes se ejecutaba
    // sola a los 500 ms sin que el jugador pudiera pensarlo)
    
    // Crear botones para cada opción
    opciones.forEach(function(opcion) {
        var item = document.createElement('div');
        item.className = 'opcion-item';
        
        if (opcion.zona) {
            item.classList.add('zona-' + opcion.zona);
        } else if (opcion.tipo === 'carta-especial') {
            item.classList.add('carta-especial');
        }
        
        item.innerHTML = 
            '<div class="opcion-icono">' + escapeHtml(opcion.icono) + '</div>' +
            '<div class="opcion-info">' +
                '<div class="opcion-nombre">' + escapeHtml(opcion.nombre) + '</div>' +
                (opcion.precio ? '<div class="opcion-precio">€' + opcion.precio + '</div>' : '') +
                (opcion.zona ? '<div class="opcion-zona">' + escapeHtml(String(opcion.zona).toUpperCase()) + '</div>' : '') +
            '</div>';
        
        item.onclick = function() {
            cerrarPopupSeleccion();
            callback(opcion);
        };
        
        opcionesEl.appendChild(item);
    });
    
    popup.style.display = 'flex';
}

function cerrarPopupSeleccion() {
    document.getElementById('popup-seleccion').style.display = 'none';
    callbackSeleccion = null;
}

function obtenerOpcionesPropiedades(jugadorId) {
    var player = players[jugadorId - 1];
    var opciones = [];
    
    player.properties.forEach(function(propIndex) {
        var cellData = boardCells[propIndex];
        opciones.push({
            id: propIndex,
            nombre: cellData.name,
            precio: cellData.price,
            zona: cellData.zone,
            icono: '🏠',
            tipo: 'propiedad'
        });
    });
    
    return opciones;
}


function obtenerOpcionesCartasEspeciales(jugadorId) {
    var player = players[jugadorId - 1];
    var opciones = [];

    if (player.getOutCards && player.getOutCards > 0) {
        for (var i = 0; i < player.getOutCards; i++) {
            opciones.push({
                id: 'salir-carcel-' + i,
                nombre: 'Carta "Salir de la Cárcel"',
                icono: '🗝️',
                tipo: 'carta-especial'
            });
        }
    }
    var guardadas = cartasEspecialesGuardadas[jugadorId] || [];
    guardadas.forEach(function(carta) {
        if (!carta.usada) {
            opciones.push({
                id: 'guardada-' + carta.id,
                nombre: carta.texto,
                icono: '🃏',
                tipo: 'carta-especial'
            });
        }
    });
    return opciones;
}

function obtenerJugadoresValidos(excluirJugador) {
    var opciones = [];
    
    players.forEach(function(player, index) {
        if (!player.bankrupt && player.id !== excluirJugador) {
            var propiedades = obtenerOpcionesPropiedades(player.id);
            var cartas = obtenerOpcionesCartasEspeciales(player.id);
            
            if (propiedades.length > 0 || cartas.length > 0) {
                opciones.push({
                    id: player.id,
                    nombre: player.name,
                    icono: '👤',
                    tipo: 'jugador',
                    propiedades: propiedades.length,
                    cartas: cartas.length
                });
            }
        }
    });
    
    return opciones;
}

// FUNCIONES ESPECÍFICAS PARA CADA ACCIÓN

function procesarPerderPropiedad(jugadorId, alTerminar) {
    var opciones = obtenerOpcionesPropiedades(jugadorId);
    if (opciones.length === 0) {
        addLogEntry('❌ ' + players[jugadorId-1].name + ' no tiene propiedades que perder');
        if (alTerminar) alTerminar(); else finalizarTurnoAutomatico(800);
        return;
    }
    mostrarPopupSeleccion('PERDER PROPIEDAD', 'Elige la propiedad que quieres perder',
        opciones, function(opcionSeleccionada) {
            aplicarPerderPropiedad(jugadorId, opcionSeleccionada.id, alTerminar);
        });
}


function procesarRobarPropiedad(jugadorId, alTerminar) {
    var jugadoresValidos = obtenerJugadoresValidos(jugadorId).filter(function(j) {
        return obtenerOpcionesPropiedades(j.id).length > 0;
    });
    if (jugadoresValidos.length === 0) {
        addLogEntry('❌ No hay jugadores con propiedades para robar');
        if (alTerminar) alTerminar(); else finalizarTurnoAutomatico(800);
        return;
    }
    mostrarPopupSeleccion('ROBAR PROPIEDAD', 'Elige a quién quieres robarle una propiedad',
        jugadoresValidos, function(jugadorSeleccionado) {
            mostrarPopupSeleccion('ROBAR PROPIEDAD',
                'Elige la propiedad que quieres robar a ' + jugadorSeleccionado.nombre,
                obtenerOpcionesPropiedades(jugadorSeleccionado.id),
                function(propiedadSeleccionada) {
                    aplicarRobarPropiedad(jugadorId, jugadorSeleccionado.id, propiedadSeleccionada.id, alTerminar);
                });
        });
}


function procesarPerderCartaEspecial(jugadorId, alTerminar) {
    var opciones = obtenerOpcionesCartasEspeciales(jugadorId);
    if (opciones.length === 0) {
        addLogEntry('❌ ' + players[jugadorId-1].name + ' no tiene cartas especiales que perder');
        if (alTerminar) alTerminar(); else finalizarTurnoAutomatico(800);
        return;
    }
    mostrarPopupSeleccion('PERDER CARTA ESPECIAL', 'Elige la carta especial que quieres perder',
        opciones, function(opcionSeleccionada) {
            aplicarPerderCartaEspecial(jugadorId, opcionSeleccionada.id, alTerminar);
        });
}


function procesarRobarCartaEspecial(jugadorId, alTerminar) {
    var jugadoresValidos = obtenerJugadoresValidos(jugadorId).filter(function(j) {
        return obtenerOpcionesCartasEspeciales(j.id).length > 0;
    });
    if (jugadoresValidos.length === 0) {
        addLogEntry('❌ No hay jugadores con cartas especiales para robar');
        if (alTerminar) alTerminar(); else finalizarTurnoAutomatico(800);
        return;
    }
    mostrarPopupSeleccion('ROBAR CARTA ESPECIAL', 'Elige a quién quieres robarle una carta especial',
        jugadoresValidos, function(jugadorSeleccionado) {
            mostrarPopupSeleccion('ROBAR CARTA ESPECIAL',
                'Elige la carta especial que quieres robar a ' + jugadorSeleccionado.nombre,
                obtenerOpcionesCartasEspeciales(jugadorSeleccionado.id),
                function(cartaSeleccionada) {
                    aplicarRobarCartaEspecial(jugadorId, jugadorSeleccionado.id, cartaSeleccionada.id, alTerminar);
                });
        });
}

// FUNCIONES DE APLICACIÓN DE EFECTOS

function aplicarPerderPropiedad(jugadorId, propiedadId, alTerminar) {
    var player = players[jugadorId - 1];
    var cellData = boardCells[propiedadId];

    player.properties = player.properties.filter(function(prop) {
        return prop !== propiedadId;
    });

    if (cellData.fractional) {
        // Pierde su participación; los demás copropietarios se quedan
        delete getParticipaciones(cellData)[jugadorId];
        recalcularOwnerFraccionada(cellData);
        if (!cellData.owner) cellData.constructions = 0;
    } else {
        delete cellData.owner;
        cellData.constructions = 0;
    }
    updateCellDisplay(propiedadId);
    recalcularMonopolios();
    addLogEntry('🏠💔 ' + player.name + ' perdió ' + cellData.name);
    updatePlayerDisplay();
    if (alTerminar) alTerminar(); else finalizarTurnoAutomatico(800);
}


function aplicarRobarPropiedad(ladronId, victimaId, propiedadId, alTerminar) {
    var ladron = players[ladronId - 1];
    var victima = players[victimaId - 1];
    var cellData = boardCells[propiedadId];

    victima.properties = victima.properties.filter(function(prop) {
        return prop !== propiedadId;
    });
    if (!Array.isArray(ladron.properties)) ladron.properties = [];
    if (ladron.properties.indexOf(propiedadId) === -1) {
        ladron.properties.push(propiedadId);
    }

    if (cellData.fractional) {
        // Se transfiere la participación de la víctima al ladrón
        var participaciones = getParticipaciones(cellData);
        var porcentajeRobado = Number(participaciones[victimaId]) || 0;
        delete participaciones[victimaId];
        if (porcentajeRobado > 0) {
            participaciones[ladronId] = (Number(participaciones[ladronId]) || 0) + porcentajeRobado;
        }
        recalcularOwnerFraccionada(cellData);
    } else {
        cellData.owner = ladronId;
    }
    updateCellDisplay(propiedadId);
    recalcularMonopolios();
    addLogEntry('🏠🔄 ' + ladron.name + ' robó ' + cellData.name + ' a ' + victima.name);
    updatePlayerDisplay();
    checkWinCondition();
    if (alTerminar) alTerminar(); else finalizarTurnoAutomatico(800);
}


function aplicarPerderCartaEspecial(jugadorId, cartaId, alTerminar) {
    var player = players[jugadorId - 1];
    if (String(cartaId).indexOf('guardada-') === 0) {
        var idGuardada = String(cartaId).slice('guardada-'.length);
        var lista = cartasEspecialesGuardadas[jugadorId] || [];
        cartasEspecialesGuardadas[jugadorId] = lista.filter(function(c) {
            return String(c.id) !== idGuardada;
        });
        addLogEntry('🃏💔 ' + player.name + ' perdió una carta guardada');
    } else if (String(cartaId).indexOf('salir-carcel') === 0) {
        player.getOutCards = Math.max(0, (player.getOutCards || 0) - 1);
        addLogEntry('🗝️💔 ' + player.name + ' perdió una carta "Salir de la Cárcel"');
    }
    updatePlayerDisplay();
    if (alTerminar) alTerminar(); else finalizarTurnoAutomatico(800);
}


function aplicarRobarCartaEspecial(ladronId, victimaId, cartaId, alTerminar) {
    var ladron = players[ladronId - 1];
    var victima = players[victimaId - 1];
    if (String(cartaId).indexOf('guardada-') === 0) {
        var idGuardada = String(cartaId).slice('guardada-'.length);
        var listaVictima = cartasEspecialesGuardadas[victimaId] || [];
        var cartaRobada = null;
        cartasEspecialesGuardadas[victimaId] = listaVictima.filter(function(c) {
            if (String(c.id) === idGuardada) { cartaRobada = c; return false; }
            return true;
        });
        if (cartaRobada) {
            if (!cartasEspecialesGuardadas[ladronId]) cartasEspecialesGuardadas[ladronId] = [];
            cartasEspecialesGuardadas[ladronId].push(cartaRobada);
            addLogEntry('🃏🔄 ' + ladron.name + ' robó una carta guardada a ' + victima.name);
        }
    } else if (String(cartaId).indexOf('salir-carcel') === 0) {
        victima.getOutCards = Math.max(0, (victima.getOutCards || 0) - 1);
        ladron.getOutCards = (ladron.getOutCards || 0) + 1;
        addLogEntry('🗝️🔄 ' + ladron.name + ' robó una carta "Salir de la Cárcel" a ' + victima.name);
    }
    updatePlayerDisplay();
    if (alTerminar) alTerminar(); else finalizarTurnoAutomatico(800);
}

// ========================================
// NUEVAS FUNCIONES DEL MONOPOLY COMPLETO
// ========================================

// 1. SISTEMA DE SUBASTAS

function iniciarSubasta(posicion) {
    if (subastaActiva) return;

    var cellData = boardCells[posicion];
    // Se subastan propiedades y estaciones sin dueño. El Parque con
    // copropietarios no se subasta: las participaciones se compran.
    var esSubastable = cellData && !cellData.owner &&
        (cellData.type === 'property' || cellData.type === 'digital-station') &&
        !(cellData.fractional && Object.keys(getParticipaciones(cellData)).length > 0);
    if (!esSubastable) {
        addLogEntry('❌ Esta casilla no se puede subastar');
        finalizarTurnoAutomatico(800);
        return;
    }

    subastaActiva = true;
    propiedadEnSubasta = posicion;
    jugadoresSubasta = [];
    pujadorActual = 0;
    pujaActual = 10; // Puja mínima
    subastaJugadorTurno = currentPlayer;
    turnoSubastaActual = currentPlayer;

    for (var i = 0; i < players.length; i++) {
        if (!players[i].bankrupt) {
            jugadoresSubasta.push({
                id: players[i].id,
                name: players[i].name,
                activo: true,
                pasado: false
            });
        }
    }

    addLogEntry('🔨 SUBASTA iniciada para ' + cellData.name + ' (precio base: €' + cellData.price + ')');
    mostrarPopupSubasta();
}

function mostrarPopupSubasta() {
    var cellData = boardCells[propiedadEnSubasta];
    var popup = document.getElementById('popup-subasta');
    
    document.getElementById('subasta-propiedad-nombre').textContent = cellData.name;
    document.getElementById('subasta-precio-base').textContent = 'Precio base: €' + cellData.price;
    document.getElementById('puja-actual').textContent = pujaActual;
    document.getElementById('pujador-actual').textContent = pujadorActual > 0 ? players[pujadorActual - 1].name : '-';
    var turnoSubastaEl = document.getElementById('turno-subasta-actual');
    if (turnoSubastaEl) {
        var pujadorEnTurno = players[(turnoSubastaActual || currentPlayer) - 1];
        turnoSubastaEl.textContent = pujadorEnTurno ? pujadorEnTurno.name : '-';
    }

    // Mostrar jugadores
    var jugadoresDiv = document.getElementById('jugadores-subasta');
    jugadoresDiv.innerHTML = '';
    
    jugadoresSubasta.forEach(function(jugador) {
        var div = document.createElement('div');
        div.className = 'jugador-subasta';
        if (jugador.activo && !jugador.pasado) div.classList.add('activo');
        if (jugador.pasado) div.classList.add('pasado');
        div.textContent = jugador.name;
        jugadoresDiv.appendChild(div);
    });
    
    popup.style.display = 'flex';
}


function realizarPuja() {
    if (!subastaActiva) return;
    var nuevaPujaInput = document.getElementById('nueva-puja');
    var nuevaPuja = parseInt(nuevaPujaInput.value);
    // Puja quien tiene el turno de subasta, no currentPlayer
    var jugadorActual = players[(turnoSubastaActual || currentPlayer) - 1];
    if (!jugadorActual) return;

    if (!nuevaPuja || nuevaPuja <= pujaActual) {
        alert('La puja debe ser mayor a €' + pujaActual);
        return;
    }
    if (nuevaPuja > jugadorActual.money) {
        alert('No tienes suficiente dinero (tienes €' + jugadorActual.money + ')');
        return;
    }

    pujaActual = nuevaPuja;
    pujadorActual = jugadorActual.id;
    nuevaPujaInput.value = '';
    addLogEntry('💰 ' + jugadorActual.name + ' puja €' + nuevaPuja);
    document.getElementById('puja-actual').textContent = pujaActual;
    document.getElementById('pujador-actual').textContent = jugadorActual.name;
    siguienteJugadorSubasta();
}


function pasarSubasta() {
    if (!subastaActiva) return;
    var jugadorActual = players[(turnoSubastaActual || currentPlayer) - 1];
    if (!jugadorActual) return;

    for (var i = 0; i < jugadoresSubasta.length; i++) {
        if (jugadoresSubasta[i].id === jugadorActual.id) {
            jugadoresSubasta[i].pasado = true;
            jugadoresSubasta[i].activo = false;
            break;
        }
    }
    addLogEntry('❌ ' + jugadorActual.name + ' pasa en la subasta');

    var jugadoresActivos = jugadoresSubasta.filter(function(j) { return j.activo && !j.pasado; });
    // Termina si no queda nadie, o si solo queda el máximo pujador
    if (jugadoresActivos.length === 0 ||
        (jugadoresActivos.length === 1 && pujadorActual === jugadoresActivos[0].id)) {
        finalizarSubasta();
    } else {
        siguienteJugadorSubasta();
    }
}


function siguienteJugadorSubasta() {
    var jugadoresActivos = jugadoresSubasta.filter(function(j) { return j.activo && !j.pasado; });
    if (jugadoresActivos.length === 0 ||
        (jugadoresActivos.length === 1 && pujadorActual === jugadoresActivos[0].id)) {
        finalizarSubasta();
        return;
    }

    var currentIndex = -1;
    for (var i = 0; i < jugadoresSubasta.length; i++) {
        if (jugadoresSubasta[i].id === turnoSubastaActual) {
            currentIndex = i;
            break;
        }
    }
    var nextIndex = (currentIndex + 1) % jugadoresSubasta.length;
    while (jugadoresSubasta[nextIndex].pasado || !jugadoresSubasta[nextIndex].activo) {
        nextIndex = (nextIndex + 1) % jugadoresSubasta.length;
    }
    // Solo cambia el turno de puja; currentPlayer queda intacto
    turnoSubastaActual = jugadoresSubasta[nextIndex].id;
    mostrarPopupSubasta();
}


function finalizarSubasta() {
    var cellData = boardCells[propiedadEnSubasta];
    var posicionSubasta = propiedadEnSubasta;

    if (cellData && pujadorActual > 0) {
        var ganador = players[pujadorActual - 1];
        ganador.money -= pujaActual;
        if (!Array.isArray(ganador.properties)) ganador.properties = [];
        if (ganador.properties.indexOf(posicionSubasta) === -1) {
            ganador.properties.push(posicionSubasta);
        }
        if (cellData.fractional) {
            // Ganar el Parque sin copropietarios = 100% en participaciones
            cellData.shareOwners = {};
            cellData.shareOwners[pujadorActual] = 100;
        }
        cellData.owner = pujadorActual;
        cellData.constructions = 0;
        addLogEntry('🏆 ' + ganador.name + ' ganó la subasta de ' + cellData.name + ' por €' + pujaActual);
        updateCellDisplay(posicionSubasta);
        if (cellData.zone) verificarMonopolio(cellData.zone, pujadorActual);
        checkWinCondition();
    } else if (cellData) {
        addLogEntry('🚫 Subasta de ' + cellData.name + ' terminó sin ganador');
    }

    subastaActiva = false;
    propiedadEnSubasta = null;
    jugadoresSubasta = [];
    pujadorActual = 0;
    pujaActual = 0;
    turnoSubastaActual = null;
    // El turno sigue siendo de quien cayó en la casilla
    if (subastaJugadorTurno) currentPlayer = subastaJugadorTurno;
    subastaJugadorTurno = null;

    document.getElementById('popup-subasta').style.display = 'none';
    updatePlayerDisplay();
    finalizarTurnoAutomatico(800);
}

// 2. PAGO PARA SALIR DE CÁRCEL
function pagarCarcel() {
    var player = players[currentPlayer - 1];
    
    if (!player.inJail) {
        addLogEntry('❌ ' + player.name + ' no está en Oscuridad Mental');
        return;
    }
    
    if (player.money < 50) {
        addLogEntry('❌ ' + player.name + ' no tiene €50 para salir de Oscuridad Mental');
        return;
    }
    
    player.money -= 50;
    player.inJail = false;
    player.jailTurns = 0;
    
    addLogEntry('🔓 ' + player.name + ' pagó €50 y salió de Oscuridad Mental');
    updatePlayerDisplay();
}

// 3. VERIFICAR MONOPOLIO DE ZONAS

function verificarMonopolio(zona, jugadorId) {
    if (!zona) return;
    var propiedadesZona = boardCells.filter(function(cellData) {
        return cellData.zone === zona && cellData.type === 'property';
    });
    // Una zona de una sola propiedad (hoteles) no da monopolio al comprarla
    if (propiedadesZona.length < 2) return;
    // Monopolio = todas las de la zona; en el Parque exige el 100%
    var duenoCompleto = function(cellData, id) {
        return cellData.owner === id &&
            (!cellData.fractional || getParticipaciones(cellData)[id] === 100);
    };
    var tieneMonopolio = propiedadesZona.every(function(cellData) {
        return duenoCompleto(cellData, jugadorId);
    });
    if (tieneMonopolio) {
        if (monopoliosActivos[zona] !== jugadorId) {
            monopoliosActivos[zona] = jugadorId;
            addLogEntry('🏆 ' + players[jugadorId - 1].name + ' tiene MONOPOLIO de zona ' + zona.toUpperCase() + '!');
            addLogEntry('💰 Alquiler DOBLE en propiedades sin construcciones de esta zona');
        }
    } else if (monopoliosActivos[zona] === jugadorId) {
        // Se revoca al perder/robar una propiedad de la zona
        delete monopoliosActivos[zona];
        addLogEntry('📉 ' + players[jugadorId - 1].name + ' perdió el monopolio de ' + zona.toUpperCase());
    }
}

// Recalcula monopolios de todas las zonas (tras perder/robar/eliminar)
function recalcularMonopolios() {
    var zonas = {};
    boardCells.forEach(function(cellData) {
        if (cellData.zone && cellData.type === 'property') zonas[cellData.zone] = true;
    });
    Object.keys(zonas).forEach(function(zona) {
        var duenoMonopolio = null;
        players.forEach(function(player) {
            var deLaZona = boardCells.filter(function(c) {
                return c.zone === zona && c.type === 'property';
            });
            var completo = deLaZona.length >= 2 && deLaZona.every(function(c) {
                return c.owner === player.id &&
                    (!c.fractional || getParticipaciones(c)[player.id] === 100);
            });
            if (completo) duenoMonopolio = player.id;
        });
        if (duenoMonopolio) monopoliosActivos[zona] = duenoMonopolio;
        else delete monopoliosActivos[zona];
    });
}

// 4. CALCULAR ALQUILER CON MONOPOLIO Y UTILITIES
function calculateRentAdvanced(cellData, position) {
    if (cellData.hipotecada) return 0;
    if (cellData.type === 'utility') {
        return calculateUtilityRent(cellData, position);
    }
    
    var baseRent = calculateRent(cellData, position);
    
    // Aplicar bono de monopolio si no tiene construcciones
    if (cellData.constructions === 0 && cellData.zone && monopoliosActivos[cellData.zone] === cellData.owner) {
        baseRent *= 2;
    }
    // Efectos de carta del propietario
    var propietario = cellData.owner ? players[cellData.owner - 1] : null;
    if (propietario) {
        if (propietario.turnosAlquilerDoble > 0) baseRent *= 2;
        if (propietario.bonoConstruccionDoble && cellData.constructions > 0) baseRent *= 2;
    }
    return baseRent;
}

function calculateUtilityRent(cellData, position) {
    var owner = players[cellData.owner - 1];
    var utilitiesOwned = 0;
    
    // Contar utilities del propietario
    for (var i = 0; i < boardCells.length; i++) {
        if (boardCells[i].type === 'utility' && boardCells[i].owner === cellData.owner) {
            utilitiesOwned++;
        }
    }
    
    // Alquiler basado en cantidad de utilities y último dado
    var multiplier = utilitiesOwned === 1 ? 4 : 10;
    return lastRoll * multiplier;
}

// 5. SISTEMA DE INTERCAMBIO
// Oferta única sincronizada en estadoExtra.intercambio. Quien propone está
// en su turno y queda en pausa; el destinatario acepta o rechaza desde su
// cliente. Al aceptar se revalida TODO antes de mover nada: si algo ya no
// cuadra (propiedad vendida/perdida, dinero insuficiente, carta usada,
// turno saltado por desconexión) la oferta se rechaza sin tocar bienes.

function jugadoresElegiblesIntercambio() {
    return players.filter(function(p) {
        if (p.id === currentPlayer || p.bankrupt) return false;
        // No se negocia con quien está controlado ni con quien me controla:
        // sería negociar consigo mismo a través del otro cliente
        if (controlTurnos && controlTurnos.turnosRestantes > 0 &&
            (controlTurnos.objetivoId === p.id ||
            (controlTurnos.objetivoId === currentPlayer &&
             controlTurnos.controladorId === p.id))) return false;
        return true;
    });
}

function iniciarIntercambio() {
    if (gameState !== 'playing') return;
    // Si hay una oferta que me afecta, el botón la reabre
    if (ofertaIntercambio && (esActorLocalDe(ofertaIntercambio.de) ||
            esActorLocalDe(ofertaIntercambio.para))) {
        intercambioDescartadoLocal = null;
        mostrarPopupIntercambio();
        return;
    }
    if (intercambioPendiente()) {
        alert('🔄 Ya hay una oferta de intercambio pendiente entre otros jugadores.');
        return;
    }
    if (!esActorLocalDe(currentPlayer)) {
        alert('🔄 Solo puedes proponer un intercambio en tu turno.');
        return;
    }
    if (subastaActiva || cartaPendiente || rentaPendiente) {
        alert('🔄 Resuelve primero la acción pendiente antes de intercambiar.');
        return;
    }
    var elegibles = jugadoresElegiblesIntercambio();
    if (!elegibles.length) {
        alert('🔄 No hay jugadores con los que intercambiar ahora.');
        return;
    }
    if (!borradorDestinoIntercambio ||
            !elegibles.some(function(p) { return p.id === borradorDestinoIntercambio; })) {
        borradorDestinoIntercambio = elegibles[0].id;
    }
    mostrarFormularioIntercambio();
}

function listaIntercambioHtml(titulo, jugadorId, prefijo) {
    var jugador = players[jugadorId - 1];
    var html = '<div class="oferta-lado"><h4>' + escapeHtml(titulo) + '</h4>';
    var propiedades = (jugador.properties || []).slice();
    if (!propiedades.length) {
        html += '<div class="intercambio-vacio">Sin propiedades</div>';
    }
    propiedades.forEach(function(pos) {
        var cellData = boardCells[pos];
        if (!cellData) return;
        var conMejoras = (cellData.constructions || 0) > 0;
        var detalle = cellData.fractional
            ? ' (' + (getParticipaciones(cellData)[jugadorId] || 0) + '%)' : '';
        if (cellData.hipotecada) detalle += ' 🏦 hipotecada';
        if (conMejoras) detalle += ' — vende las mejoras antes';
        html += '<label class="intercambio-item">' +
            '<input type="checkbox" name="' + prefijo + '-prop" value="' + pos + '"' +
            (conMejoras ? ' disabled' : '') + '> ' +
            escapeHtml(cellData.name) + escapeHtml(detalle) + '</label>';
    });
    var cartas = (cartasEspecialesGuardadas[jugadorId] || [])
        .filter(function(c) { return !c.usada; });
    cartas.forEach(function(carta) {
        html += '<label class="intercambio-item">' +
            '<input type="checkbox" name="' + prefijo + '-carta" value="' +
            escapeHtml(String(carta.id)) + '"> 🃏 ' + escapeHtml(carta.texto) + '</label>';
    });
    html += '<label class="intercambio-dinero">Dinero € ' +
        '<input type="number" id="' + prefijo + '-dinero" min="0" step="10" value="0" ' +
        'max="' + Math.max(0, jugador.money) + '"> (tiene €' + jugador.money + ')</label>';
    html += '</div>';
    return html;
}

function mostrarFormularioIntercambio() {
    var popup = document.getElementById('popup-intercambio');
    var contenido = document.getElementById('intercambio-contenido');
    var controles = document.getElementById('intercambio-controles');
    var elegibles = jugadoresElegiblesIntercambio();
    var destino = players[borradorDestinoIntercambio - 1];
    document.getElementById('jugador1-intercambio').textContent =
        players[currentPlayer - 1].name;
    document.getElementById('jugador2-intercambio').textContent =
        destino ? destino.name : '';
    var opcionesDestino = elegibles.map(function(p) {
        return '<option value="' + p.id + '"' +
            (p.id === borradorDestinoIntercambio ? ' selected' : '') + '>' +
            escapeHtml(p.name) + '</option>';
    }).join('');
    contenido.innerHTML =
        '<label class="intercambio-destino">Intercambiar con: ' +
        '<select id="intercambio-destino">' + opcionesDestino + '</select></label>' +
        '<p class="intercambio-nota">Tu turno quedará en pausa hasta que responda ' +
        '(o canceles la oferta). Las propiedades con mejoras no se pueden ' +
        'intercambiar; las hipotecadas pasan con su hipoteca.</p>' +
        '<div class="intercambio-ofertas">' +
        listaIntercambioHtml('Tú ofreces', currentPlayer, 'ofrece') +
        listaIntercambioHtml('Tú pides', borradorDestinoIntercambio, 'pide') +
        '</div>';
    controles.innerHTML =
        '<button type="button" onclick="enviarOfertaIntercambio()">📤 ENVIAR OFERTA</button>' +
        '<button type="button" onclick="cerrarIntercambio()">🚪 CERRAR</button>';
    var select = document.getElementById('intercambio-destino');
    if (select) {
        select.onchange = function() {
            borradorDestinoIntercambio = Number(select.value);
            mostrarFormularioIntercambio();
        };
    }
    popup.style.display = 'flex';
}

function leerLadoIntercambio(prefijo) {
    var propiedades = Array.prototype.slice
        .call(document.querySelectorAll('input[name="' + prefijo + '-prop"]:checked'))
        .map(function(el) { return Number(el.value); });
    var cartas = Array.prototype.slice
        .call(document.querySelectorAll('input[name="' + prefijo + '-carta"]:checked'))
        .map(function(el) { return el.value; });
    var dineroEl = document.getElementById(prefijo + '-dinero');
    var dinero = dineroEl ? Math.floor(Number(dineroEl.value) || 0) : 0;
    return { propiedades: propiedades, dinero: dinero, cartas: cartas };
}

// RTDB elimina los arrays vacíos al guardar: una oferta que vuelve de
// Firebase puede traer ofrece/pide sin propiedades o sin cartas (p. ej.
// ofrecer una propiedad a cambio de dinero: pide.propiedades no existe).
// Sin normalizar, aceptar reventaba en pide.propiedades.forEach a mitad
// de la ejecución (dinero y propiedad ya movidos en quien acepta, oferta
// aún pendiente y sin sincronizar: el otro cliente quedaba bloqueado).
function normalizarOfertaIntercambio(oferta) {
    if (!oferta || typeof oferta !== 'object') return oferta;
    ['ofrece', 'pide'].forEach(function(clave) {
        var lado = oferta[clave];
        if (!lado || typeof lado !== 'object') lado = {};
        ['propiedades', 'cartas'].forEach(function(campo) {
            var valor = lado[campo];
            if (Array.isArray(valor)) {
                lado[campo] = valor.filter(function(v) {
                    return v !== null && v !== undefined;
                });
            } else if (valor && typeof valor === 'object') {
                // Claves numéricas con huecos: RTDB lo devuelve como objeto
                lado[campo] = Object.keys(valor)
                    .sort(function(a, b) { return Number(a) - Number(b); })
                    .map(function(k) { return valor[k]; })
                    .filter(function(v) { return v !== null && v !== undefined; });
            } else {
                lado[campo] = [];
            }
        });
        lado.propiedades = lado.propiedades.map(Number)
            .filter(function(pos) { return Number.isInteger(pos); });
        lado.dinero = Number.isInteger(lado.dinero) ? lado.dinero : 0;
        oferta[clave] = lado;
    });
    return oferta;
}

function ladoVacioIntercambio(lado) {
    lado = lado || {};
    return !(lado.propiedades || []).length && !(lado.cartas || []).length &&
        !(lado.dinero > 0);
}

// Devuelve un mensaje de error o null si la oferta es ejecutable ahora
function validarIntercambio(oferta) {
    if (!oferta) return 'No hay oferta';
    normalizarOfertaIntercambio(oferta);
    var de = players[oferta.de - 1];
    var para = players[oferta.para - 1];
    if (!de || !para || de.id === para.id) return 'Jugadores no válidos';
    if (de.bankrupt || para.bankrupt) return 'Un jugador está eliminado';
    if (oferta.de !== currentPlayer) {
        return 'El turno de quien propuso ya pasó';
    }
    if (controlTurnos && controlTurnos.turnosRestantes > 0 &&
            controlTurnos.objetivoId === oferta.para) {
        return 'El destinatario está controlado por otro jugador';
    }
    var lados = [
        { jugador: de, lado: oferta.ofrece },
        { jugador: para, lado: oferta.pide }
    ];
    for (var i = 0; i < lados.length; i++) {
        var jugador = lados[i].jugador;
        var lado = lados[i].lado || {};
        if (!Number.isInteger(lado.dinero) || lado.dinero < 0) {
            return 'Cantidad de dinero no válida';
        }
        if (lado.dinero > jugador.money) {
            return jugador.name + ' ya no tiene €' + lado.dinero;
        }
        var vistas = {};
        var propiedades = lado.propiedades || [];
        for (var j = 0; j < propiedades.length; j++) {
            var pos = propiedades[j];
            if (vistas[pos]) return 'Propiedad repetida en la oferta';
            vistas[pos] = true;
            var cellData = boardCells[pos];
            if (!cellData) return 'Propiedad inexistente en la oferta';
            var esSuya = cellData.fractional
                ? (getParticipaciones(cellData)[jugador.id] || 0) > 0
                : cellData.owner === jugador.id;
            if (!esSuya) {
                return jugador.name + ' ya no tiene ' + cellData.name;
            }
            if ((cellData.constructions || 0) > 0) {
                return cellData.name + ' tiene mejoras: véndelas antes de intercambiar';
            }
        }
        var cartas = lado.cartas || [];
        var mano = cartasEspecialesGuardadas[jugador.id] || [];
        for (var k = 0; k < cartas.length; k++) {
            var existe = mano.some(function(c) {
                return String(c.id) === String(cartas[k]) && !c.usada;
            });
            if (!existe) return jugador.name + ' ya no tiene una carta de la oferta';
        }
    }
    if (ladoVacioIntercambio(oferta.ofrece) && ladoVacioIntercambio(oferta.pide)) {
        return 'La oferta está vacía';
    }
    return null;
}

function enviarOfertaIntercambio() {
    if (intercambioPendiente()) return;
    if (!esActorLocalDe(currentPlayer)) return;
    var oferta = {
        id: 'oferta-' + Date.now() + '-' + Math.floor(Math.random() * 1e9),
        de: currentPlayer,
        para: borradorDestinoIntercambio,
        ofrece: leerLadoIntercambio('ofrece'),
        pide: leerLadoIntercambio('pide'),
        estado: 'pendiente',
        version: 1,
        creadaEn: Date.now(),
        // En multijugador caduca para no dejar la partida en pausa si el
        // destinatario se desconecta; en local no caduca
        expiraEn: esMultijugador() ? Date.now() + 90000 : null,
        motivo: null
    };
    var error = validarIntercambio(oferta);
    if (error) {
        alert('🔄 ' + error);
        return;
    }
    ofertaIntercambio = oferta;
    intercambioActivo = true;
    jugadorIntercambio1 = oferta.de;
    jugadorIntercambio2 = oferta.para;
    intercambioDescartadoLocal = null;
    addLogEntry('🔄 ' + players[oferta.de - 1].name + ' propone un intercambio a ' +
        players[oferta.para - 1].name);
    mostrarPopupIntercambio();
    updateButtonStates();
}

function resumenLadoIntercambio(jugadorId, lado) {
    var partes = [];
    (lado.propiedades || []).forEach(function(pos) {
        var cellData = boardCells[pos];
        if (!cellData) return;
        var detalle = cellData.fractional
            ? ' (' + (getParticipaciones(cellData)[jugadorId] || 0) + '%)' : '';
        if (cellData.hipotecada) detalle += ' 🏦 hipotecada';
        partes.push('🏠 ' + cellData.name + detalle);
    });
    (lado.cartas || []).forEach(function(cartaId) {
        var mano = cartasEspecialesGuardadas[jugadorId] || [];
        var carta = mano.filter(function(c) {
            return String(c.id) === String(cartaId);
        })[0];
        partes.push('🃏 ' + (carta ? carta.texto : 'Carta guardada'));
    });
    if (lado.dinero > 0) partes.push('💰 €' + lado.dinero);
    return partes.length ? partes.join('<br>') : '<em>Nada</em>';
}

function mostrarPopupIntercambio() {
    var popup = document.getElementById('popup-intercambio');
    if (!popup) return;
    if (!ofertaIntercambio) {
        popup.style.display = 'none';
        return;
    }
    var oferta = normalizarOfertaIntercambio(ofertaIntercambio);
    var de = players[oferta.de - 1];
    var para = players[oferta.para - 1];
    if (!de || !para) {
        popup.style.display = 'none';
        return;
    }
    document.getElementById('jugador1-intercambio').textContent = de.name;
    document.getElementById('jugador2-intercambio').textContent = para.name;
    var contenido = document.getElementById('intercambio-contenido');
    var controles = document.getElementById('intercambio-controles');
    var resumen = '<div class="intercambio-ofertas">' +
        '<div class="oferta-lado"><h4>' + escapeHtml(de.name) + ' ofrece:</h4>' +
        resumenLadoIntercambio(oferta.de, oferta.ofrece) + '</div>' +
        '<div class="oferta-lado"><h4>' + escapeHtml(para.name) + ' entrega:</h4>' +
        resumenLadoIntercambio(oferta.para, oferta.pide) + '</div></div>';

    if (oferta.estado === 'pendiente') {
        if (esActorLocalDe(oferta.para)) {
            contenido.innerHTML = '<p class="intercambio-nota">' +
                escapeHtml(de.name) + ' te propone este intercambio:</p>' + resumen;
            controles.innerHTML =
                '<button type="button" onclick="aceptarIntercambio()">✅ ACEPTAR</button>' +
                '<button type="button" onclick="rechazarIntercambio()">❌ RECHAZAR</button>' +
                '<button type="button" onclick="cerrarIntercambio()">⏳ DECIDIR LUEGO</button>';
        } else if (esActorLocalDe(oferta.de)) {
            contenido.innerHTML = '<p class="intercambio-nota">⏳ Esperando la respuesta de ' +
                escapeHtml(para.name) + '. Tu turno está en pausa.</p>' + resumen;
            controles.innerHTML =
                '<button type="button" onclick="cancelarIntercambio()">🚫 CANCELAR OFERTA</button>' +
                '<button type="button" onclick="cerrarIntercambio()">🚪 CERRAR</button>';
        } else {
            popup.style.display = 'none';
            return;
        }
    } else {
        var textoEstado = {
            aceptada: '✅ Intercambio aceptado y ejecutado.',
            rechazada: '❌ Intercambio rechazado.',
            cancelada: '🚫 Oferta cancelada.'
        }[oferta.estado] || oferta.estado;
        if (oferta.motivo) textoEstado += ' ' + oferta.motivo;
        contenido.innerHTML = '<p class="intercambio-nota">' +
            escapeHtml(textoEstado) + '</p>' + resumen;
        controles.innerHTML =
            '<button type="button" onclick="cerrarIntercambioFinal()">🚪 CERRAR</button>';
    }
    popup.style.display = 'flex';
}

// Al aplicar estado sincronizado: mostrar/ocultar según mi papel, sin
// reabrir lo que ya cerré en este cliente (el botón INTERCAMBIAR reabre)
function actualizarPopupIntercambioDesdeSync() {
    var popup = document.getElementById('popup-intercambio');
    if (!popup) return;
    if (!ofertaIntercambio) {
        popup.style.display = 'none';
        return;
    }
    var clave = ofertaIntercambio.id + ':' + ofertaIntercambio.version;
    var meAfecta = esActorLocalDe(ofertaIntercambio.de) ||
        esActorLocalDe(ofertaIntercambio.para);
    if (!meAfecta || intercambioDescartadoLocal === clave) {
        popup.style.display = 'none';
        return;
    }
    mostrarPopupIntercambio();
}

function resolverIntercambio(estado, motivo) {
    if (!ofertaIntercambio) return;
    ofertaIntercambio.estado = estado;
    ofertaIntercambio.motivo = motivo || null;
    ofertaIntercambio.version = (ofertaIntercambio.version || 1) + 1;
    intercambioActivo = false;
    intercambioDescartadoLocal = null;
    mostrarPopupIntercambio();
    updatePlayerDisplay();
}

function aceptarIntercambio() {
    if (!intercambioPendiente() || !esActorLocalDe(ofertaIntercambio.para)) return;
    var oferta = normalizarOfertaIntercambio(ofertaIntercambio);
    var error = validarIntercambio(oferta);
    if (error) {
        addLogEntry('🔄 Intercambio no ejecutado: ' + error);
        resolverIntercambio('rechazada', error);
        return;
    }
    var de = players[oferta.de - 1];
    var para = players[oferta.para - 1];
    // Todo validado: ahora se mueve todo de una vez
    de.money += oferta.pide.dinero - oferta.ofrece.dinero;
    para.money += oferta.ofrece.dinero - oferta.pide.dinero;
    oferta.ofrece.propiedades.forEach(function(pos) {
        transferirPropiedadDirecta(oferta.de, oferta.para, pos, { voluntario: true });
    });
    oferta.pide.propiedades.forEach(function(pos) {
        transferirPropiedadDirecta(oferta.para, oferta.de, pos, { voluntario: true });
    });
    function moverCartas(desdeId, haciaId, cartaIds) {
        if (!cartaIds || !cartaIds.length) return;
        var manoDesde = cartasEspecialesGuardadas[desdeId] || [];
        if (!cartasEspecialesGuardadas[haciaId]) cartasEspecialesGuardadas[haciaId] = [];
        cartaIds.forEach(function(cartaId) {
            var indice = manoDesde.findIndex(function(c) {
                return String(c.id) === String(cartaId);
            });
            if (indice !== -1) {
                cartasEspecialesGuardadas[haciaId].push(manoDesde.splice(indice, 1)[0]);
            }
        });
        cartasEspecialesGuardadas[desdeId] = manoDesde;
    }
    moverCartas(oferta.de, oferta.para, oferta.ofrece.cartas);
    moverCartas(oferta.para, oferta.de, oferta.pide.cartas);
    recalcularMonopolios();
    addLogEntry('✅ Intercambio ejecutado entre ' + de.name + ' y ' + para.name);
    pagarDeudas(de.id);
    pagarDeudas(para.id);
    checkWinCondition();
    resolverIntercambio('aceptada');
}

function rechazarIntercambio() {
    if (!intercambioPendiente() || !esActorLocalDe(ofertaIntercambio.para)) return;
    addLogEntry('❌ ' + players[ofertaIntercambio.para - 1].name +
        ' rechazó el intercambio');
    resolverIntercambio('rechazada');
}

function cancelarIntercambio() {
    if (!intercambioPendiente() || !esActorLocalDe(ofertaIntercambio.de)) return;
    addLogEntry('🚫 ' + players[ofertaIntercambio.de - 1].name +
        ' canceló su oferta de intercambio');
    resolverIntercambio('cancelada');
}

// Cierre local (no sincroniza): la oferta sigue viva y se puede reabrir
function cerrarIntercambio() {
    if (ofertaIntercambio) {
        intercambioDescartadoLocal =
            ofertaIntercambio.id + ':' + ofertaIntercambio.version;
    }
    document.getElementById('popup-intercambio').style.display = 'none';
}

// Cierre definitivo de una oferta ya resuelta (sincroniza la limpieza)
function cerrarIntercambioFinal() {
    ofertaIntercambio = null;
    intercambioActivo = false;
    jugadorIntercambio1 = null;
    jugadorIntercambio2 = null;
    intercambioDescartadoLocal = null;
    document.getElementById('popup-intercambio').style.display = 'none';
    updateButtonStates();
}

// Compatibilidad con el popup antiguo
function añadirAOferta(jugador) {
    iniciarIntercambio();
}

// 6. CARTAS GUARDABLES
function inicializarCartasGuardadas() {
    for (var i = 1; i <= players.length; i++) {
        cartasEspecialesGuardadas[i] = [];
    }
}

function mostrarCartasGuardadas() {
    // Mis cartas (en multijugador no las del jugador en turno); usarlas
    // solo en mi turno o en el turno que controlo
    var miId = idJugadorLocal() || currentPlayer;
    var jugador = players[miId - 1];
    var cartas = cartasEspecialesGuardadas[miId] || [];
    var puedoUsar = miId === currentPlayer && esActorLocalDe(miId) &&
        !accionBloqueadaPorIntercambio();
    
    var popup = document.getElementById('popup-cartas-guardadas');
    var lista = document.getElementById('cartas-lista');
    
    lista.innerHTML = '';
    
    if (cartas.length === 0) {
        lista.innerHTML = '<div style="text-align: center; color: #666; padding: 20px;">No tienes cartas guardadas</div>';
    } else {
        cartas.forEach(function(carta) {
            var div = document.createElement('div');
            div.className = 'carta-guardada' + (carta.usada ? ' usada' : '');
            div.innerHTML = '<strong>' + escapeHtml(carta.tipo) + '</strong><br>' + escapeHtml(carta.texto);
            
            if (!carta.usada && puedoUsar) {
                div.onclick = function() {
                    usarCartaGuardada(carta.id);
                };
            } else if (!carta.usada) {
                div.innerHTML += '<br><small>Solo puedes usarla en tu turno</small>';
            }
            
            lista.appendChild(div);
        });
    }
    
    popup.style.display = 'flex';
}

function cerrarCartasGuardadas() {
    document.getElementById('popup-cartas-guardadas').style.display = 'none';
}


function usarCartaGuardada(cartaId) {
    if (!esActorLocalDe(currentPlayer) || accionBloqueadaPorIntercambio()) return;
    var cartas = cartasEspecialesGuardadas[currentPlayer] || [];
    var indice = -1;
    for (var i = 0; i < cartas.length; i++) {
        if (cartas[i].id === cartaId) { indice = i; break; }
    }
    if (indice === -1 || cartas[indice].usada) return;
    var carta = cartas[indice];
    var jugador = players[currentPlayer - 1];

    // El bono de cárcel no se gasta si no estás retenido
    if (carta.texto.indexOf('Bono de movilidad') !== -1 && !jugador.inJail) {
        addLogEntry('ℹ️ Guarda el bono para cuando estés en Retención Municipal');
        cerrarCartasGuardadas();
        return;
    }

    // Se retira de la mano antes de aplicar: un solo uso, sin re-guardado
    cartas.splice(indice, 1);
    cerrarCartasGuardadas();
    addLogEntry('🃏 ' + jugador.name + ' usó carta guardada: ' + carta.tipo);
    aplicarEfectoCarta(carta.texto, carta.tipo, currentPlayer, {
        desdeGuardada: true,
        noFinalizarTurno: turnPhase === 'roll'
    });
}

function guardarCarta(jugadorId, carta, tipo) {
    if (!cartasEspecialesGuardadas[jugadorId]) {
        cartasEspecialesGuardadas[jugadorId] = [];
    }
    
    cartasEspecialesGuardadas[jugadorId].push({
        texto: carta,
        tipo: tipo,
        usada: false,
        id: Date.now() + Math.random()
    });
    
    addLogEntry('🃏 ' + players[jugadorId - 1].name + ' guardó una carta especial');
}



// 8. LÍMITE DE CONSTRUCCIONES
function verificarLimiteConstrucciones(tipo) {
    if (tipo === 'casa') {
        return casasDisponibles > 0;
    } else if (tipo === 'hotel') {
        return hotelesDisponibles > 0;
    }
    return false;
}

function usarConstruccion(tipo) {
    if (tipo === 'casa' && casasDisponibles > 0) {
        casasDisponibles--;
    } else if (tipo === 'hotel' && hotelesDisponibles > 0) {
        hotelesDisponibles--;
        casasDisponibles += 3; // El complejo premium sustituye a las 3 casas
    }
}

function liberarConstruccion(tipo, cantidad) {
    if (tipo === 'casa') {
        casasDisponibles += cantidad;
    } else if (tipo === 'hotel') {
        hotelesDisponibles += cantidad;
    }
}

// 9. BANCARROTA AVANZADA
function handleBankruptcyAdvanced(player, acreedor) {
    player.bankrupt = true;
    
    addLogEntry('💀 ' + player.name + ' se declaró en bancarrota');
    
    if (acreedor) {
        // Transferir propiedades al acreedor
        for (var i = 0; i < player.properties.length; i++) {
            var propIndex = player.properties[i];
            var cellData = boardCells[propIndex];

            if (cellData.fractional) {
                var porcentajeTransferido = Number(getParticipaciones(cellData)[player.id]) || 0;
                delete cellData.shareOwners[player.id];
                cellData.shareOwners[acreedor.id] = (Number(cellData.shareOwners[acreedor.id]) || 0) + porcentajeTransferido;
                cellData.owner = Number(Object.keys(cellData.shareOwners)[0]);
            } else {
                cellData.owner = acreedor.id;
            }
            if (acreedor.properties.indexOf(propIndex) === -1) acreedor.properties.push(propIndex);
            
            var cell = document.querySelector('[data-index="' + propIndex + '"]');
            if (cell) {
                // Cambiar color de propietario
                for (var j = 1; j <= 6; j++) {
                    cell.classList.remove('owner-' + j);
                }
                cell.classList.add('owner-' + acreedor.id);
            }
        }
        
        // Transferir dinero restante
        acreedor.money += player.money;
        addLogEntry('💰 ' + acreedor.name + ' heredó las propiedades y €' + player.money + ' de ' + player.name);
    } else {
        // Subastar propiedades
        for (var i = 0; i < player.properties.length; i++) {
            var propIndex = player.properties[i];
            if (boardCells[propIndex].fractional) {
                delete getParticipaciones(boardCells[propIndex])[player.id];
                var restantes = Object.keys(boardCells[propIndex].shareOwners);
                boardCells[propIndex].owner = restantes.length ? Number(restantes[0]) : null;
                updateCellDisplay(propIndex);
                continue;
            }
            delete boardCells[propIndex].owner;
            boardCells[propIndex].constructions = 0;
            
            setTimeout(function(index) {
                iniciarSubasta(index);
            }, i * 2000, propIndex);
        }
    }
    
    player.properties = [];
    player.money = 0;
    
    var playerPiece = document.querySelector('.player' + player.id);
    if (playerPiece) playerPiece.classList.add('bankrupt');
    
    updatePlayerDisplay();
}

// 10. IMPUESTOS VARIABLES
function handleTaxAdvanced(player, cellData) {
    if (cellData.name === 'IMPUESTO MOTIVACIONAL') {
        // Opción: pagar €200 o 10% del patrimonio
        var patrimonio = calcularPatrimonio(player);
        var impuesto10 = Math.floor(patrimonio * 0.1);
        
        if (impuesto10 < 200) {
            player.money -= impuesto10;
            addLogEntry('💸 ' + player.name + ' pagó €' + impuesto10 + ' (10% del patrimonio)');
        } else {
            var opcion = confirm('¿Pagar €200 fijo o €' + impuesto10 + ' (10% del patrimonio)?');
            var amount = opcion ? 200 : impuesto10;
            player.money -= amount;
            addLogEntry('💸 ' + player.name + ' pagó €' + amount + ' de impuestos');
        }
    } else {
        var amount = cellData.amount || 200;
        player.money -= amount;
        addLogEntry('💸 ' + player.name + ' pagó €' + amount + ' de impuestos');
    }
    
    updatePlayerDisplay();
}

function calcularPatrimonio(player) {
    var total = player.money;
    
    // Sumar valor de propiedades (hipotecada vale su precio menos la hipoteca)
    for (var i = 0; i < player.properties.length; i++) {
        var cellData = boardCells[player.properties[i]];
        total += valorPropiedadParaJugador(cellData, player.id);
        if (cellData.hipotecada) total -= valorHipoteca(cellData);
        
        // Sumar valor de construcciones
        if (cellData.constructions > 0) {
            var zone = zoneData[cellData.zone];
            if (zone) {
                total += cellData.constructions * zone.mentorCost;
            }
        }
    }
    
    return total;
}

// SISTEMA DE POPUPS DE OPCIONES DE CASILLA
function mostrarOpcionesCasilla(player, cellData, position) {
    var popup = document.getElementById('popup-opciones-casilla');
    var titulo = document.getElementById('opciones-titulo');
    var casillaNombre = document.getElementById('opciones-casilla-nombre');
    var precioInfo = document.getElementById('opciones-precio-info');
    var botonesContainer = document.getElementById('opciones-botones');
    
    // Configurar información de la casilla
    titulo.textContent = 'OPCIONES DISPONIBLES';
    casillaNombre.textContent = cellData.name;
    
    if (cellData.price) {
        var porcentaje = cellData.fractional ? Math.min(cellData.shareSize || 25, porcentajeDisponible(cellData)) : 100;
        var precioMostrado = Math.round(cellData.price * porcentaje / 100);
        precioInfo.textContent = cellData.fractional
            ? 'Participación: ' + porcentaje + '% · €' + precioMostrado + ' · Disponible: ' + porcentajeDisponible(cellData) + '%'
            : 'Precio: €' + precioMostrado;
        precioInfo.style.display = 'block';
    } else {
        precioInfo.style.display = 'none';
    }
    
    // Limpiar botones anteriores
    botonesContainer.innerHTML = '';
    
    // Generar botones según el estado de la casilla
    if (!cellData.owner || (cellData.fractional && porcentajeDisponible(cellData) > 0)) {
        // Propiedad disponible
        var costeCompra = cellData.fractional
            ? Math.round(cellData.price * Math.min(cellData.shareSize || 25, porcentajeDisponible(cellData)) / 100)
            : cellData.price;
        if (player.money >= costeCompra) {
            var textoCompra = cellData.fractional
                ? '🌳 COMPRAR ' + Math.min(cellData.shareSize || 25, porcentajeDisponible(cellData)) + '%'
                : '🏠 COMPRAR PROPIEDAD';
            var btnComprar = crearBotonOpcion(textoCompra, 'comprar', function() {
                cerrarOpcionesCasilla();
                comprarPropiedadDirecta(position);
            });
            botonesContainer.appendChild(btnComprar);
        }
        
        // Subasta solo sin dueño y sin copropietarios (Parque se compra por %)
        var hayCopropietarios = cellData.fractional &&
            Object.keys(getParticipaciones(cellData)).length > 0;
        if (!cellData.owner && !hayCopropietarios) {
            var btnSubasta = crearBotonOpcion('🔨 INICIAR SUBASTA', 'subasta', function() {
                cerrarOpcionesCasilla();
                iniciarSubasta(position);
            });
            botonesContainer.appendChild(btnSubasta);
        }

    } else if (cellData.owner === player.id) {
        // Propiedad propia: construir exige control completo (100% en Parque)
        var controlCompletoOpciones = !cellData.fractional ||
            getParticipaciones(cellData)[player.id] === 100;
        if (controlCompletoOpciones && cellData.zone && cellData.constructions < 4 &&
                !cellData.hipotecada) {
            var zone = zoneData[cellData.zone];
            if (zone && player.money >= zone.mentorCost) {
                var btnConstruir = crearBotonOpcion('🏗️ CONSTRUIR MENTORÍA (€' + zone.mentorCost + ')', 'construir', function() {
                    cerrarOpcionesCasilla();
                    construirMentoriaDirecta(position);
                });
                botonesContainer.appendChild(btnConstruir);
            }
        }
        if (cellData.constructions > 0 && cellData.zone && zoneData[cellData.zone]) {
            var reembolsoOpcion = Math.floor(
                cellData.constructions * zoneData[cellData.zone].mentorCost / 2);
            botonesContainer.appendChild(crearBotonOpcion(
                '🏗️ VENDER MEJORAS (€' + reembolsoOpcion + ')', 'pasar-turno',
                function() {
                    cerrarOpcionesCasilla();
                    venderConstrucciones(position);
                    finalizarTurnoAutomatico(800);
                }));
        }
        if (controlCompletoOpciones && cellData.hipotecada) {
            if (player.money >= costeDeshipoteca(cellData)) {
                botonesContainer.appendChild(crearBotonOpcion(
                    '🏦 DESHIPOTECAR (€' + costeDeshipoteca(cellData) + ')', 'comprar',
                    function() {
                        cerrarOpcionesCasilla();
                        deshipotecarPropiedad(position);
                        finalizarTurnoAutomatico(800);
                    }));
            }
        } else if (controlCompletoOpciones && !(cellData.constructions > 0)) {
            botonesContainer.appendChild(crearBotonOpcion(
                '🏦 HIPOTECAR (€' + valorHipoteca(cellData) + ')', 'pasar-turno',
                function() {
                    cerrarOpcionesCasilla();
                    hipotecarPropiedad(position);
                    finalizarTurnoAutomatico(800);
                }));
        }
    }
    
    // Botón para continuar sin hacer nada
    var btnContinuar = crearBotonOpcion('⏭️ CONTINUAR', 'pasar-turno', function() {
        cerrarOpcionesCasilla();
        finalizarTurnoAutomatico(400);
    });
    botonesContainer.appendChild(btnContinuar);
    
    // Mostrar popup
    popup.style.display = 'flex';
    
    // Bloquear botones de acción
    document.getElementById('roll-btn').disabled = true;
}

function mostrarOpcionesCarcel(player) {
    var popup = document.getElementById('popup-opciones-casilla');
    var titulo = document.getElementById('opciones-titulo');
    var casillaNombre = document.getElementById('opciones-casilla-nombre');
    var precioInfo = document.getElementById('opciones-precio-info');
    var botonesContainer = document.getElementById('opciones-botones');
    
    // Configurar información de la cárcel
    titulo.textContent = 'OPCIONES EN RETENCIÓN MUNICIPAL';
    casillaNombre.textContent = 'Debes resolver el trámite municipal';
    precioInfo.textContent = 'Costo de libertad: €50 · Intentos sin dobles: ' +
        (player.jailTurns || 0) + '/3 (al tercero pagas €50 y te mueves lo tirado)';
    precioInfo.style.display = 'block';
    
    // Limpiar botones anteriores
    botonesContainer.innerHTML = '';
    
    // Opción de pagar para salir
    if (player.money >= 50) {
        var btnPagar = crearBotonOpcion('🔓 PAGAR LIBERTAD (€50)', 'pagar-carcel', function() {
            cerrarOpcionesCasilla();
            pagarCarcelDirecta();
        });
        botonesContainer.appendChild(btnPagar);
    }
    
    // Opción de usar el bono guardado / carta de salir gratis
    var bono = (cartasEspecialesGuardadas[player.id] || []).filter(function(c) {
        return !c.usada && c.texto.indexOf('Bono de movilidad') !== -1;
    })[0];
    if (bono || player.getOutCards > 0) {
        var btnBono = crearBotonOpcion('🚌 USAR BONO DE MOVILIDAD', 'comprar', function() {
            cerrarOpcionesCasilla();
            if (bono) {
                cartasEspecialesGuardadas[player.id] =
                    cartasEspecialesGuardadas[player.id].filter(function(c) {
                        return c.id !== bono.id;
                    });
            } else {
                player.getOutCards--;
            }
            player.inJail = false;
            player.jailTurns = 0;
            addLogEntry('🚌 ' + player.name + ' salió de Retención Municipal con el bono');
            turnPhase = 'roll';
            document.getElementById('roll-btn').disabled = false;
            updatePlayerDisplay();
            if (typeof window.sincronizarAccionLocal === 'function') {
                window.sincronizarAccionLocal();
            }
        });
        botonesContainer.appendChild(btnBono);
    }

    // Opción de intentar salir tirando dados
    var btnTirar = crearBotonOpcion('🎲 TIRAR DADOS (Intentar dobles)', 'pasar-turno', function() {
        cerrarOpcionesCasilla();
        pasarTurnoCarcel();
    });
    botonesContainer.appendChild(btnTirar);
    
    // Mostrar popup
    popup.style.display = 'flex';
    
    // Bloquear botones de acción
    document.getElementById('roll-btn').disabled = true;
}

function crearBotonOpcion(texto, clase, callback) {
    var boton = document.createElement('button');
    boton.textContent = texto;
    boton.className = 'opcion-boton ' + clase;
    boton.onclick = callback;
    return boton;
}

function cerrarOpcionesCasilla() {
    var popup = document.getElementById('popup-opciones-casilla');
    var opcionesVisual = popup.querySelector('.opciones-visual');
    
    // Limpiar clases específicas
    opcionesVisual.classList.remove('impuesto');
    
    popup.style.display = 'none';
}

function comprarPropiedadDirecta(position) {
    var player = players[currentPlayer - 1];
    if (!Array.isArray(player.properties)) player.properties = [];
    var cellData = boardCells[position];

    if (cellData.fractional) {
        comprarParticipacion(position, player);
        finalizarTurnoAutomatico(800);
        return;
    }
    
    var precioDirecta = precioConDescuento(player, cellData.price || 0);
    if (player.money >= precioDirecta) {
        player.money -= precioDirecta;
        consumirDescuento(player, cellData.price, precioDirecta);
        cellData.owner = player.id;
        player.properties.push(position);

        addLogEntry('🏠 ' + player.name + ' compró ' + cellData.name + ' por €' + precioDirecta);
        giveFollowers(player.id, 15, 'Comprar propiedad');
        checkAchievement(player.id, 'alpha_velocidad');
        checkAchievement(player.id, 'primer_millonario');
        updateCellDisplay(position);
        updatePlayerDisplay();
        if (cellData.zone) {
            verificarMonopolio(cellData.zone, player.id);
        }
        checkWinCondition();
    } else {
        addLogEntry('❌ ' + player.name + ' no tiene suficiente dinero para comprar ' + cellData.name);
    }
    finalizarTurnoAutomatico(800);
}


function construirMentoriaDirecta(position) {
    var player = players[currentPlayer - 1];
    var cellData = boardCells[position];
    var zone = cellData.zone ? zoneData[cellData.zone] : null;
    var controlCompleto = !cellData.fractional || getParticipaciones(cellData)[player.id] === 100;

    if (!zone || cellData.owner !== player.id || !controlCompleto || cellData.hipotecada || (cellData.constructions || 0) >= 4) {
        addLogEntry('❌ No puedes construir aquí (necesitas el 100% si es copropiedad)');
        finalizarTurnoAutomatico(800);
        return;
    }
    // Respetar el suministro de casas/hoteles también por esta ruta
    var tipoConstruccion = (cellData.constructions || 0) === 3 ? 'hotel' : 'casa';
    if (!verificarLimiteConstrucciones(tipoConstruccion)) {
        addLogEntry('❌ No quedan ' + (tipoConstruccion === 'hotel' ? 'hoteles' : 'casas') + ' disponibles');
        finalizarTurnoAutomatico(800);
        return;
    }

    if (player.money >= zone.mentorCost) {
        player.money -= zone.mentorCost;
        usarConstruccion(tipoConstruccion);
        cellData.constructions++;
        var constructionName = cellData.constructions === 4 ? 'Complejo premium ⭐' : 'Mejora ' + cellData.constructions;
        addLogEntry('🏗️ ' + player.name + ' construyó ' + constructionName + ' en ' + cellData.name + ' por €' + zone.mentorCost);
        player.totalMentorias = (player.totalMentorias || 0) + 1;
        recalcularConstruccionesJugador(player.id);
        giveFollowers(player.id, 20, 'Construir mentoría');
        checkAchievement(player.id, 'mentor_supremo');
        updateCellDisplay(position);
        updatePlayerDisplay();
        updateAllConstructions();
    } else {
        addLogEntry('❌ ' + player.name + ' no tiene suficiente dinero para construir');
    }
    finalizarTurnoAutomatico(800);
}

function pagarCarcelDirecta() {
    var player = players[currentPlayer - 1];
    
    if (player.money >= 50) {
        player.money -= 50;
        player.inJail = false;
        player.jailTurns = 0;
        
        addLogEntry('🔓 ' + player.name + ' pagó €50 y salió de Retención Municipal');
        updatePlayerDisplay();
        
        // Permitir tirar dados
        turnPhase = 'roll';
        document.getElementById('roll-btn').disabled = false;
    } else {
        addLogEntry('❌ ' + player.name + ' no tiene €50 para pagar la libertad');
    }
}

function pasarTurnoCarcel() {
    var player = players[currentPlayer - 1];
    
    // Intentar salir tirando dados
    var dice1 = Math.floor(Math.random() * 6) + 1;
    var dice2 = Math.floor(Math.random() * 6) + 1;
    var isDouble = dice1 === dice2;
    
    document.getElementById('dice1').textContent = dice1;
    document.getElementById('dice2').textContent = dice2;
    
    if (isDouble) {
        // Salir con dobles
        player.inJail = false;
        player.jailTurns = 0;
        doblesConsecutivos = 0;
        debeSeguitTirando = false;
        
        document.getElementById('dice-result').textContent = '¡Dobles! Sales de Retención Municipal';
        addLogEntry('🎲 ' + player.name + ' sacó dobles (' + dice1 + '+' + dice2 + ') y salió de Retención Municipal');
        
        // Mover al jugador
        movePlayer(currentPlayer, dice1 + dice2);
        
        turnPhase = 'action';
        document.getElementById('roll-btn').disabled = true;
    } else {
        player.jailTurns++;
        document.getElementById('dice-result').textContent = 'Sin dobles - Turno ' + player.jailTurns + '/3 en cárcel';
        
        if (player.jailTurns >= 3) {
            // Tercer intento sin dobles: pagas €50 (parcial + deuda si no
            // llegas, como cualquier impago) y te mueves lo tirado.
            // Antes salías gratis y con tirada nueva completa.
            player.inJail = false;
            player.jailTurns = 0;
            var pagadoCarcel = Math.min(50, Math.max(0, player.money));
            player.money -= pagadoCarcel;
            addLogEntry('🌅 ' + player.name + ' salió de Retención Municipal tras 3 intentos pagando €' + pagadoCarcel);
            if (pagadoCarcel < 50 && !registrarBancarrota(player, 0)) {
                crearDeuda(player.id, 0, 50 - pagadoCarcel, 'Retención Municipal');
            }
            if (!player.bankrupt) {
                movePlayer(currentPlayer, dice1 + dice2);
                turnPhase = 'action';
                document.getElementById('roll-btn').disabled = true;
            } else {
                finalizarTurnoAutomatico(800);
            }
        } else {
            addLogEntry('⏸️ ' + player.name + ' no sacó dobles y sigue en Retención Municipal (' + player.jailTurns + '/3)');
            nextPlayer();
        }
    }
    
    updatePlayerDisplay();
}

// SISTEMA DE POPUP PARA IMPUESTOS
function mostrarPopupImpuesto(player, cellData) {
    // Prestigio: evadir el próximo impuesto
    if (player.saltarImpuesto) {
        player.saltarImpuesto = false;
        addLogEntry('📈 ' + player.name + ' evadió el impuesto de ' +
            cellData.name + ' con su prestigio');
        updatePlayerDisplay();
        finalizarTurnoAutomatico(800);
        return;
    }
    var popup = document.getElementById('popup-opciones-casilla');
    var opcionesVisual = popup.querySelector('.opciones-visual');
    var titulo = document.getElementById('opciones-titulo');
    var casillaNombre = document.getElementById('opciones-casilla-nombre');
    var precioInfo = document.getElementById('opciones-precio-info');
    var botonesContainer = document.getElementById('opciones-botones');
    
    // Aplicar estilo específico de impuesto
    opcionesVisual.classList.add('impuesto');
    
    // Configurar información del impuesto
    titulo.textContent = '💸 IMPUESTO A PAGAR';
    casillaNombre.textContent = cellData.name;
    
    // Calcular el impuesto a pagar
    var impuesto = 0;
    var mensaje = '';
    var tieneOpcion = false;
    
    if (cellData.name === 'IMPUESTO MOTIVACIONAL') {
        // Opción: pagar €200 o 10% del patrimonio
        var patrimonio = calcularPatrimonio(player);
        var impuesto10 = Math.floor(patrimonio * 0.1);
        
        if (impuesto10 < 200) {
            impuesto = impuesto10;
            mensaje = 'Pagas €' + impuesto + ' (10% de tu patrimonio de €' + patrimonio + ')';
        } else {
            tieneOpcion = true;
            mensaje = 'Elige: €200 fijo o €' + impuesto10 + ' (10% de tu patrimonio de €' + patrimonio + ')';
        }
    } else if (cellData.name === 'MULTA HACIENDA') {
        impuesto = cellData.amount || 100;
        mensaje = 'Debes pagar €' + impuesto + ' de multa a Hacienda';
    } else {
        impuesto = cellData.amount || 200;
        mensaje = 'Debes pagar €' + impuesto + ' de impuestos';
    }
    
    precioInfo.textContent = mensaje;
    precioInfo.style.display = 'block';
    
    // Limpiar botones anteriores
    botonesContainer.innerHTML = '';
    
    if (tieneOpcion) {
        // Caso especial: IMPUESTO MOTIVACIONAL con opción
        var patrimonio = calcularPatrimonio(player);
        var impuesto10 = Math.floor(patrimonio * 0.1);
        
        var btnFijo = crearBotonOpcion('💰 PAGAR €200 (FIJO)', 'impuesto', function() {
            cerrarOpcionesCasilla();
            pagarImpuestoDirecto(player, 200, 'Pagó €200 fijo de Impuesto Motivacional');
        });
        botonesContainer.appendChild(btnFijo);
        
        var btnPorcentaje = crearBotonOpcion('📊 PAGAR €' + impuesto10 + ' (10% PATRIMONIO)', 'impuesto', function() {
            cerrarOpcionesCasilla();
            pagarImpuestoDirecto(player, impuesto10, 'Pagó €' + impuesto10 + ' (10% del patrimonio)');
        });
        botonesContainer.appendChild(btnPorcentaje);
        
    } else {
        // Caso normal: pagar impuesto fijo
        if (player.money >= impuesto) {
            var btnPagar = crearBotonOpcion('💸 PAGAR €' + impuesto, 'impuesto', function() {
                cerrarOpcionesCasilla();
                pagarImpuestoDirecto(player, impuesto, 'Pagó €' + impuesto + ' de ' + cellData.name);
            });
            botonesContainer.appendChild(btnPagar);
        } else {
            // Sin dinero: hipotecar/vender mejoras o pago parcial + deuda,
            // igual que el alquiler (antes era bancarrota directa)
            var btnHipotecar = crearBotonOpcion('🏦 HIPOTECAR / VENDER MEJORAS', 'impuesto', function() {
                cerrarOpcionesCasilla();
                showPlayerProperties();
                // Al cerrar propiedades se vuelve a este popup de impuesto
                impuestoPendienteTrasHipoteca = { player: player, cellData: cellData };
            });
            botonesContainer.appendChild(btnHipotecar);
            var btnParcial = crearBotonOpcion('💳 PAGAR PARCIAL + DEUDA', 'impuesto', function() {
                cerrarOpcionesCasilla();
                pagarImpuestoDirecto(player, impuesto, 'Pagó impuesto de ' + cellData.name);
            });
            botonesContainer.appendChild(btnParcial);
        }
    }
    
    // Mostrar popup
    popup.style.display = 'flex';
    
    // Bloquear botones de acción
    document.getElementById('roll-btn').disabled = true;
}

function pagarImpuestoDirecto(player, cantidad, mensaje) {
    if (player.money >= cantidad) {
        player.money -= cantidad;
        addLogEntry('💸 ' + player.name + ' ' + mensaje);
    } else {
        var pagado = player.money;
        player.money = 0;
        addLogEntry('💸 ' + player.name + ' pagó €' + pagado + ' de €' + cantidad +
            ' de impuesto');
        if (!registrarBancarrota(player, 0)) {
            crearDeuda(player.id, 0, cantidad - pagado, 'Impuesto');
        }
    }
    updatePlayerDisplay();
    finalizarTurnoAutomatico(800);
}

// SISTEMA DE POPUP PARA WIFI PREMIUM
function mostrarPopupWifiPremium(player) {
    var popup = document.getElementById('popup-opciones-casilla');
    var opcionesVisual = popup.querySelector('.opciones-visual');
    var titulo = document.getElementById('opciones-titulo');
    var casillaNombre = document.getElementById('opciones-casilla-nombre');
    var precioInfo = document.getElementById('opciones-precio-info');
    var botonesContainer = document.getElementById('opciones-botones');
    
    // Aplicar estilo específico (usaremos el estilo normal, no de impuesto)
    opcionesVisual.classList.remove('impuesto');
    
    // Configurar información del WiFi Premium
    titulo.textContent = '📶 WIFI PREMIUM DISPONIBLE';
    casillaNombre.textContent = 'WIFI PREMIUM';
    
    // Calcular cuánto cobrará
    var otrosJugadores = 0;
    for (var i = 0; i < players.length; i++) {
        if (players[i].id !== player.id && !players[i].bankrupt) {
            otrosJugadores++;
        }
    }
    
    var totalCobro = otrosJugadores * 20;
    precioInfo.textContent = 'Todos los jugadores te pagan €20 por usar tu contraseña WiFi (Total: €' + totalCobro + ')';
    precioInfo.style.display = 'block';
    
    // Limpiar botones anteriores
    botonesContainer.innerHTML = '';
    
    // Botón para cobrar el WiFi
    var btnCobrar = crearBotonOpcion('📶 COBRAR WIFI PREMIUM (€' + totalCobro + ')', 'comprar', function() {
        cerrarOpcionesCasilla();
        cobrarWifiPremium(player);
    });
    botonesContainer.appendChild(btnCobrar);
    
    // Mostrar popup
    popup.style.display = 'flex';
    
    // Bloquear botones de acción
    document.getElementById('roll-btn').disabled = true;
}

function cobrarWifiPremium(player) {
    var totalCobrado = 0;
    var jugadoresPagaron = [];
    
    // Cobrar €20 a cada jugador
    for (var i = 0; i < players.length; i++) {
        if (players[i].id !== player.id && !players[i].bankrupt) {
            var pago = Math.min(20, players[i].money); // No puede pagar más de lo que tiene
            players[i].money -= pago;
            player.money += pago;
            totalCobrado += pago;
            
            if (pago === 20) {
                jugadoresPagaron.push(players[i].name);
            } else {
                jugadoresPagaron.push(players[i].name + ' (€' + pago + ')');
            }
        }
    }
    
    if (totalCobrado > 0) {
        addLogEntry('📶 ' + player.name + ' cobró €' + totalCobrado + ' por WiFi Premium de: ' + jugadoresPagaron.join(', '));
    } else {
        addLogEntry('📶 ' + player.name + ' ofreció WiFi Premium pero nadie tenía dinero para pagar');
    }
    
    updatePlayerDisplay();
    finalizarTurnoAutomatico(800);
}

// SISTEMA DE POPUP PARA INSTAGRAM VERIFICADO
function mostrarPopupInstagramVerificado(player) {
    var popup = document.getElementById('popup-opciones-casilla');
    var opcionesVisual = popup.querySelector('.opciones-visual');
    var titulo = document.getElementById('opciones-titulo');
    var casillaNombre = document.getElementById('opciones-casilla-nombre');
    var precioInfo = document.getElementById('opciones-precio-info');
    var botonesContainer = document.getElementById('opciones-botones');
    
    // Aplicar estilo específico (usaremos el estilo normal, no de impuesto)
    opcionesVisual.classList.remove('impuesto');
    
    // Configurar información del Instagram Verificado
    titulo.textContent = '✅ INSTAGRAM VERIFICADO';
    casillaNombre.textContent = 'INSTAGRAM VERIFICADO';
    
    // Calcular cuánto cobrará
    var otrosJugadores = 0;
    for (var i = 0; i < players.length; i++) {
        if (players[i].id !== player.id && !players[i].bankrupt) {
            otrosJugadores++;
        }
    }
    
    var totalCobro = otrosJugadores * 30;
    precioInfo.textContent = 'Todos los jugadores te pagan €30 por colaboraciones en tu Instagram verificado (Total: €' + totalCobro + ')';
    precioInfo.style.display = 'block';
    
    // Limpiar botones anteriores
    botonesContainer.innerHTML = '';
    
    // Botón para cobrar las colaboraciones
    var btnCobrar = crearBotonOpcion('✅ COBRAR COLABORACIONES (€' + totalCobro + ')', 'comprar', function() {
        cerrarOpcionesCasilla();
        cobrarInstagramVerificado(player);
    });
    botonesContainer.appendChild(btnCobrar);
    
    // Mostrar popup
    popup.style.display = 'flex';
    
    // Bloquear botones de acción
    document.getElementById('roll-btn').disabled = true;
}

function cobrarInstagramVerificado(player) {
    var totalCobrado = 0;
    var jugadoresPagaron = [];
    
    // Cobrar €30 a cada jugador
    for (var i = 0; i < players.length; i++) {
        if (players[i].id !== player.id && !players[i].bankrupt) {
            var pago = Math.min(30, players[i].money); // No puede pagar más de lo que tiene
            players[i].money -= pago;
            player.money += pago;
            totalCobrado += pago;
            
            if (pago === 30) {
                jugadoresPagaron.push(players[i].name);
            } else {
                jugadoresPagaron.push(players[i].name + ' (€' + pago + ')');
            }
        }
    }
    
    if (totalCobrado > 0) {
        addLogEntry('✅ ' + player.name + ' cobró €' + totalCobrado + ' por colaboraciones de Instagram de: ' + jugadoresPagaron.join(', '));
    } else {
        addLogEntry('✅ ' + player.name + ' ofreció colaboraciones pero nadie tenía dinero para pagar');
    }
    
    updatePlayerDisplay();
    finalizarTurnoAutomatico(800);
}

// SISTEMA DE POPUP PARA PAGO DE RENTA
function mostrarPopupRenta(player, owner, cellData, rent) {
    // Guardar información de la renta pendiente
    rentaPendiente = {
        player: player,
        owner: owner,
        cellData: cellData,
        rent: rent
    };
    
    // Configurar el popup
    document.getElementById('renta-propiedad-nombre').textContent = cellData.name;
    var nombresPropietarios = cellData.fractional
        ? Object.keys(getParticipaciones(cellData)).map(function(playerId) {
            var copropietario = players[playerId - 1];
            return (copropietario ? copropietario.name : 'Jugador ' + playerId) + ' (' + cellData.shareOwners[playerId] + '%)';
        }).join(', ')
        : owner.name;
    document.getElementById('renta-propietario').textContent = (cellData.fractional ? 'Copropietarios: ' : 'Propietario: ') + nombresPropietarios;
    document.getElementById('renta-cantidad').textContent = rent;
    
    // Información de construcciones
    var construccionesInfo = '';
    if (cellData.constructions === 4) {
        construccionesInfo = '🚀 Lanzamiento Final';
    } else if (cellData.constructions > 0) {
        construccionesInfo = '🏗️ ' + cellData.constructions + ' mentoría' + (cellData.constructions > 1 ? 's' : '');
    } else {
        construccionesInfo = '🏠 Sin construcciones';
    }
    document.getElementById('renta-construcciones-info').textContent = construccionesInfo;
    
    // Verificar si el jugador puede pagar
    var pagarBtn = document.getElementById('pagar-renta-btn');
    if (player.money >= rent) {
        pagarBtn.disabled = false;
        pagarBtn.textContent = '💰 PAGAR RENTA';
        pagarBtn.style.opacity = '1';
    } else if (player.money > 0) {
        pagarBtn.disabled = false;
        pagarBtn.textContent = '💳 PAGAR PARCIAL + DEUDA';
        pagarBtn.style.opacity = '1';
    } else {
        pagarBtn.disabled = false;
        pagarBtn.textContent = '💳 CREAR DEUDA';
        pagarBtn.style.opacity = '1';
    }
    
    // Si no llega, puede hipotecar/vender mejoras antes de pagar
    var hipotecarBtn = document.getElementById('hipotecar-renta-btn');
    if (hipotecarBtn) {
        hipotecarBtn.style.display = player.money < rent ? '' : 'none';
    }

    // Mostrar el popup
    document.getElementById('popup-renta').style.display = 'flex';
}

function pagarRentaDirecta() {
    if (!rentaPendiente) return;

    var player = rentaPendiente.player;
    var owner = rentaPendiente.owner;
    var cellData = rentaPendiente.cellData;
    var rent = rentaPendiente.rent;

    // Protección anti-alquiler de prestigio: no se paga este alquiler
    if (player.proteccionAlquilerTurnos > 0 && rent > 0) {
        addLogEntry('📈 ' + player.name + ' no pagó el alquiler de ' +
            cellData.name + ' por su protección de prestigio');
        document.getElementById('popup-renta').style.display = 'none';
        rentaPendiente = null;
        updatePlayerDisplay();
        finalizarTurnoAutomatico(800);
        return;
    }

    function repartirEntrePropietarios(cantidad) {
        var receptores = [];
        if (!cellData.fractional) {
            owner.money += cantidad;
            receptores.push(owner.id);
        } else {
            var reparto = repartirCantidadEntreCopropietarios(
                cantidad, getParticipaciones(cellData));
            Object.keys(reparto).forEach(function(playerId) {
                var receptor = players[Number(playerId) - 1];
                if (receptor && reparto[playerId] > 0) {
                    receptor.money += reparto[playerId];
                    receptores.push(receptor.id);
                }
            });
        }
        // Cobrar alquiler también sirve para saldar deudas propias
        receptores.forEach(function(id) { pagarDeudas(id); });
        if (!cellData.fractional) {
            giveFollowers(owner.id, 10, 'Cobrar alquiler');
            checkAchievement(owner.id, 'primer_millonario');
        }
    }

    var constructionInfo = cellData.constructions === 4
        ? ' (Complejo premium ⭐)'
        : cellData.constructions > 0
            ? ' (' + cellData.constructions + ' mejoras)' : '';

    if (player.money >= rent) {
        player.money -= rent;
        repartirEntrePropietarios(rent);
        addLogEntry('💸 ' + player.name + ' pagó €' + rent + ' a ' +
            (cellData.fractional ? 'los copropietarios' : owner.name) +
            constructionInfo);
    } else {
        var cantidadPagada = Math.max(0, player.money);
        var deudaRestante = rent - cantidadPagada;
        player.money = 0;
        if (cantidadPagada > 0) {
            repartirEntrePropietarios(cantidadPagada);
            addLogEntry('💸 ' + player.name + ' pagó €' + cantidadPagada +
                ' a ' + owner.name + constructionInfo);
        }
        if (!registrarBancarrota(player, owner.id)) {
            if (cellData.fractional) {
                var repartoDeuda = repartirCantidadEntreCopropietarios(
                    deudaRestante, getParticipaciones(cellData));
                Object.keys(repartoDeuda).forEach(function(playerId) {
                    if (repartoDeuda[playerId] > 0) {
                        crearDeuda(player.id, Number(playerId),
                            repartoDeuda[playerId], 'Renta de ' + cellData.name);
                    }
                });
                addLogEntry('💳 ' + player.name + ' debe €' + deudaRestante +
                    ' a los copropietarios de ' + cellData.name);
            } else {
                crearDeuda(player.id, owner.id, deudaRestante,
                    'Renta de ' + cellData.name);
                addLogEntry('💳 ' + player.name + ' debe €' + deudaRestante +
                    ' a ' + owner.name + ' por ' + cellData.name);
            }
        }
    }

    document.getElementById('popup-renta').style.display = 'none';
    rentaPendiente = null;
    updatePlayerDisplay();
    finalizarTurnoAutomatico(800);
}

// SISTEMA DE DEUDAS

// Contador único de bancarrotas para todo impago (alquiler, impuesto,
// cárcel y cartas): a la tercera, eliminación a favor del acreedor.
// Devuelve true si el jugador quedó eliminado (no crear más deuda).
function registrarBancarrota(player, acreedorId) {
    if (!contadorBancarrotas[player.id]) contadorBancarrotas[player.id] = 0;
    contadorBancarrotas[player.id]++;
    addLogEntry('⚠️ ' + player.name + ' - Bancarrota ' +
        contadorBancarrotas[player.id] + '/3');
    if (contadorBancarrotas[player.id] >= 3) {
        eliminarJugadorPorBancarrotas(player.id, acreedorId || 0);
        return true;
    }
    checkAchievement(player.id, 'superviviente');
    return false;
}

function crearDeuda(deudorId, acreedorId, cantidad, concepto) {
    if (cantidad <= 0) return;
    if (!deudasPendientes[deudorId]) deudasPendientes[deudorId] = [];
    deudasPendientes[deudorId].push({
        acreedor: acreedorId || 0,
        cantidad: cantidad,
        concepto: concepto
    });
    var nombreAcreedor = acreedorId && players[acreedorId - 1]
        ? players[acreedorId - 1].name : 'la banca';
    addLogEntry('📋 Deuda registrada: ' + players[deudorId-1].name +
        ' debe €' + cantidad + ' a ' + nombreAcreedor);
}

function pagarDeudas(jugadorId, profundidad) {
    if (!deudasPendientes[jugadorId] || deudasPendientes[jugadorId].length === 0) {
        return;
    }
    profundidad = profundidad || 0;
    
    var player = players[jugadorId - 1];
    var deudasPagadas = [];
    var deudasRestantes = [];
    
    for (var i = 0; i < deudasPendientes[jugadorId].length; i++) {
        var deuda = deudasPendientes[jugadorId][i];
        var acreedor = deuda.acreedor ? players[deuda.acreedor - 1] : null;
        var nombreAcreedor = acreedor ? acreedor.name : 'la banca';

        if (player.money >= deuda.cantidad) {
            player.money -= deuda.cantidad;
            if (acreedor) acreedor.money += deuda.cantidad;
            deudasPagadas.push(deuda);
            addLogEntry('💰 ' + player.name + ' pagó €' + deuda.cantidad + ' a ' + nombreAcreedor + ' (' + deuda.concepto + ')');
        } else if (player.money > 0) {
            var pagoParcial = player.money;
            player.money = 0;
            if (acreedor) acreedor.money += pagoParcial;
            deuda.cantidad -= pagoParcial;
            deudasRestantes.push(deuda);
            addLogEntry('💸 ' + player.name + ' pagó €' + pagoParcial + ' a ' + nombreAcreedor + ' (quedan €' + deuda.cantidad + ')');
        } else {
            // No puede pagar nada
            deudasRestantes.push(deuda);
        }
    }
    
    // Actualizar deudas pendientes
    if (deudasRestantes.length > 0) {
        deudasPendientes[jugadorId] = deudasRestantes;
    } else {
        delete deudasPendientes[jugadorId];
        addLogEntry('✅ ' + player.name + ' ha pagado todas sus deudas');
    }
    // Quien cobra una deuda puede saldar a su vez las suyas
    if (profundidad < 4) {
        var acreedoresCobrados = {};
        deudasPagadas.forEach(function(d) {
            if (d.acreedor) acreedoresCobrados[d.acreedor] = true;
        });
        Object.keys(acreedoresCobrados).forEach(function(id) {
            pagarDeudas(Number(id), profundidad + 1);
        });
    }
}
 
function eliminarJugadorPorBancarrotas(jugadorId, acreedorId) {
    var player = players[jugadorId - 1];
    if (!player || player.bankrupt) return;
    var acreedor = acreedorId && acreedorId !== jugadorId
        ? players[acreedorId - 1] : null;
    if (acreedor && acreedor.bankrupt) acreedor = null;

    player.bankrupt = true;
    if (acreedor && player.money > 0) acreedor.money += player.money;
    player.money = 0;
    player.inJail = false;
    debeSeguitTirando = false;
    doblesConsecutivos = 0;

    // Propiedades: al acreedor si es un jugador (con mejoras e hipoteca
    // tal cual); si es la banca vuelven libres, sin mejoras (suministro
    // liberado) y sin hipoteca. Antes se repartían entre todos.
    var propiedades = (player.properties || []).slice();
    propiedades.forEach(function(pos) {
        var cellData = boardCells[pos];
        if (!cellData) return;
        if (acreedor) {
            transferirPropiedadDirecta(jugadorId, acreedor.id, pos,
                { voluntario: true });
        } else if (cellData.fractional) {
            delete getParticipaciones(cellData)[jugadorId];
            recalcularOwnerFraccionada(cellData);
            if (!cellData.owner) {
                cellData.constructions = 0;
                cellData.hipotecada = false;
            }
            updateCellDisplay(pos);
        } else {
            if (cellData.constructions === 4) liberarConstruccion('hotel', 1);
            else if (cellData.constructions > 0) {
                liberarConstruccion('casa', cellData.constructions);
            }
            cellData.owner = null;
            cellData.constructions = 0;
            cellData.hipotecada = false;
            updateCellDisplay(pos);
        }
    });
    player.properties = [];
    player.constructions = 0;
    if (acreedor) recalcularConstruccionesJugador(acreedor.id);

    // Cartas guardadas: al acreedor o se pierden
    var cartas = cartasEspecialesGuardadas[jugadorId] || [];
    if (acreedor && cartas.length) {
        if (!cartasEspecialesGuardadas[acreedor.id]) {
            cartasEspecialesGuardadas[acreedor.id] = [];
        }
        cartasEspecialesGuardadas[acreedor.id] =
            cartasEspecialesGuardadas[acreedor.id].concat(cartas);
    }
    cartasEspecialesGuardadas[jugadorId] = [];

    // Deudas: las suyas se cancelan; las que le debían pasan al acreedor
    delete deudasPendientes[jugadorId];
    Object.keys(deudasPendientes).forEach(function(deudorId) {
        deudasPendientes[deudorId] = deudasPendientes[deudorId].filter(function(d) {
            if (d.acreedor !== jugadorId) return true;
            if (acreedor) { d.acreedor = acreedor.id; return true; }
            return false;
        });
        if (!deudasPendientes[deudorId].length) delete deudasPendientes[deudorId];
    });
    delete proteccionesActivas[jugadorId];

    // Control de turnos y oferta pendiente que le afecten se cancelan
    if (controlTurnos && controlTurnos.turnosRestantes > 0 &&
            (controlTurnos.objetivoId === jugadorId ||
             controlTurnos.controladorId === jugadorId)) {
        controlTurnos.turnosRestantes = 0;
        controlTurnos.version = (controlTurnos.version || 1) + 1;
    }
    if (intercambioPendiente() &&
            (ofertaIntercambio.de === jugadorId ||
             ofertaIntercambio.para === jugadorId)) {
        ofertaIntercambio.estado = 'cancelada';
        ofertaIntercambio.motivo = 'Un jugador fue eliminado';
        ofertaIntercambio.version = (ofertaIntercambio.version || 1) + 1;
        intercambioActivo = false;
        actualizarPopupIntercambioDesdeSync();
    }

    recalcularMonopolios();
    var piezas = document.querySelectorAll('.player-piece.player' + jugadorId);
    for (var i = 0; i < piezas.length; i++) piezas[i].remove();
    addLogEntry('💀 ' + player.name + ' ha sido ELIMINADO del juego por 3 bancarrotas' +
        (acreedor ? '; sus bienes pasan a ' + acreedor.name : '; sus bienes vuelven a la banca'));
    updatePlayerDisplay();
    updatePlayerPieces();
    checkWinCondition();
}


// ===== SISTEMA DE ESTACIONES DIGITALES =====

function handleDigitalStation(player, cellData, position) {
    if (!cellData.owner) {
        // Estación disponible para comprar
        mostrarOpcionesEstacionDigital(player, cellData, position);
    } else if (cellData.owner === player.id) {
        addLogEntry('📱 ' + player.name + ' está en su propia estación digital');
        if (cellData.hipotecada && player.money >= costeDeshipoteca(cellData)) {
            mostrarOpcionesEstacionPropia(player, cellData, position);
        } else {
            finalizarTurnoAutomatico(800);
        }
    } else if (cellData.hipotecada) {
        addLogEntry('🏦 ' + cellData.name + ' está hipotecada: sin alquiler');
        finalizarTurnoAutomatico(800);
    } else {
        var owner = players[cellData.owner - 1];
        if (owner && owner.sinCobrarAlquilerTurnos > 0) {
            addLogEntry('🚫 ' + owner.name + ' no puede cobrar alquileres ahora');
            finalizarTurnoAutomatico(800);
            return;
        }
        var rent = calculateDigitalStationRent(cellData.owner);
        
        mostrarPopupRentaEstacion(player, owner, cellData, rent);
    }
}

function calculateDigitalStationRent(ownerId) {
    var stationsOwned = 0;
    
    // Contar estaciones digitales del propietario
    for (var i = 0; i < boardCells.length; i++) {
        if (boardCells[i].type === 'digital-station' && boardCells[i].owner === ownerId) {
            stationsOwned++;
        }
    }
    
    // Alquiler escalado: 1=€25, 2=€50, 3=€100, 4=€200
    return digitalStationData.baseRent[stationsOwned - 1] || 25;
}

function mostrarOpcionesEstacionPropia(player, cellData, position) {
    var popup = document.getElementById('popup-opciones-casilla');
    document.getElementById('opciones-titulo').textContent = 'ESTACIÓN HIPOTECADA';
    document.getElementById('opciones-casilla-nombre').textContent = cellData.name;
    var precioInfo = document.getElementById('opciones-precio-info');
    precioInfo.textContent = 'Deshipotecar cuesta €' + costeDeshipoteca(cellData);
    precioInfo.style.display = 'block';
    var botonesContainer = document.getElementById('opciones-botones');
    botonesContainer.innerHTML = '';
    botonesContainer.appendChild(crearBotonOpcion(
        '🏦 DESHIPOTECAR (€' + costeDeshipoteca(cellData) + ')', 'comprar',
        function() {
            cerrarOpcionesCasilla();
            deshipotecarPropiedad(position);
            finalizarTurnoAutomatico(800);
        }));
    botonesContainer.appendChild(crearBotonOpcion('⏭️ CONTINUAR', 'pasar-turno',
        function() {
            cerrarOpcionesCasilla();
            finalizarTurnoAutomatico(400);
        }));
    popup.style.display = 'flex';
    document.getElementById('roll-btn').disabled = true;
}

function mostrarOpcionesEstacionDigital(player, cellData, position) {
    var popup = document.getElementById('popup-opciones-casilla');
    var titulo = document.getElementById('opciones-titulo');
    var casillaNombre = document.getElementById('opciones-casilla-nombre');
    var precioInfo = document.getElementById('opciones-precio-info');
    var botonesContainer = document.getElementById('opciones-botones');
    
    // Configurar información de la estación
    titulo.textContent = '📱 ESTACIÓN DIGITAL DISPONIBLE';
    casillaNombre.textContent = cellData.name;
    precioInfo.textContent = 'Precio: €' + cellData.price + ' | Alquiler escalado según estaciones poseídas';
    precioInfo.style.display = 'block';
    
    // Limpiar botones anteriores
    botonesContainer.innerHTML = '';
    
    // Botón para comprar si tiene dinero
    if (player.money >= cellData.price) {
        var btnComprar = crearBotonOpcion('📱 COMPRAR ESTACIÓN (€' + cellData.price + ')', 'comprar', function() {
            cerrarOpcionesCasilla();
            comprarEstacionDigital(position);
        });
        botonesContainer.appendChild(btnComprar);
    }
    
    // Botón para iniciar subasta
    var btnSubasta = crearBotonOpcion('🔨 INICIAR SUBASTA', 'subasta', function() {
        cerrarOpcionesCasilla();
        iniciarSubasta(position);
    });
    botonesContainer.appendChild(btnSubasta);
    
    // Botón para continuar
    var btnContinuar = crearBotonOpcion('⏭️ CONTINUAR', 'pasar-turno', function() {
        cerrarOpcionesCasilla();
        finalizarTurnoAutomatico(400);
    });
    botonesContainer.appendChild(btnContinuar);
    
    // Mostrar popup
    popup.style.display = 'flex';
    document.getElementById('roll-btn').disabled = true;
}

function comprarEstacionDigital(position) {
    var player = players[currentPlayer - 1];
    if (!Array.isArray(player.properties)) player.properties = [];
    var cellData = boardCells[position];
    
    var precioEstacion = precioConDescuento(player, cellData.price || 0);
    if (player.money >= precioEstacion) {
        player.money -= precioEstacion;
        consumirDescuento(player, cellData.price, precioEstacion);
        cellData.owner = player.id;
        player.properties.push(position);

        // Contar estaciones digitales totales del jugador
        var stationsOwned = 0;
        for (var i = 0; i < boardCells.length; i++) {
            if (boardCells[i].type === 'digital-station' && boardCells[i].owner === player.id) {
                stationsOwned++;
            }
        }
        
        var rentInfo = digitalStationData.baseRent[stationsOwned - 1];
        
        addLogEntry('📱 ' + player.name + ' compró ' + cellData.name + ' por €' + precioEstacion);
        addLogEntry('📊 Ahora tiene ' + stationsOwned + ' estación(es) digital(es) - Alquiler: €' + rentInfo);
        
        if (stationsOwned === 4) {
            addLogEntry('🏆 ' + player.name + ' tiene TODAS las estaciones digitales - ¡Monopolio digital!');
        }
        
        // Ganar seguidores por comprar estación digital
        giveFollowers(player.id, 50, 'Estación Digital');
        
        // Verificar logro de monopolista digital
        checkAchievement(player.id, 'monopolista_digital');
        
        playSound('good', 'buyProperty');
        
        updateCellDisplay(position);
        updatePlayerDisplay();
    } else {
        addLogEntry('❌ ' + player.name + ' no tiene suficiente dinero para comprar ' + cellData.name);
    }
    finalizarTurnoAutomatico(800);
}


function mostrarPopupRentaEstacion(player, owner, cellData, rent) {
    // Reutiliza el popup de renta normal (IDs existentes y pago/deuda
    // consistentes). Antes buscaba renta-propiedad/renta-info, que no
    // existen, y rompía con TypeError bloqueando el turno.
    var stationsOwned = 0;
    for (var i = 0; i < boardCells.length; i++) {
        if (boardCells[i].type === 'digital-station' && boardCells[i].owner === owner.id) {
            stationsOwned++;
        }
    }
    mostrarPopupRenta(player, owner, cellData, rent);
    var infoElement = document.getElementById('renta-construcciones-info');
    if (infoElement) {
        infoElement.textContent = 'Propietario tiene ' + stationsOwned + ' estación(es)';
    }
    // mostrarPopupRenta no toca onclick; aseguramos el handler normal
    // por si una versión anterior lo hubiera sustituido
    var btnPagar = document.getElementById('pagar-renta-btn');
    if (btnPagar) btnPagar.onclick = function() { pagarRentaDirecta(); };
    document.getElementById('roll-btn').disabled = true;
}

function pagarRentaEstacionDirecta(playerId, ownerId, rent, stationName) {
    var player = players[playerId - 1];
    var owner = players[ownerId - 1];
    
    player.money -= rent;
    owner.money += rent;
    
    addLogEntry('💸 ' + player.name + ' pagó €' + rent + ' a ' + owner.name + ' por ' + stationName);
    
    // Cerrar popup
    document.getElementById('popup-renta').style.display = 'none';
    
    updatePlayerDisplay();
    finalizarTurnoAutomatico(800);
}

// ===== SISTEMAS LLADOS AVANZADOS =====

// Inicializar todos los sistemas LLADOS
function inicializarSistemasLlados() {
    // Inicializar seguidores y logros para cada jugador
    for (var i = 0; i < players.length; i++) {
        var playerId = players[i].id;
        playerFollowers[playerId] = players[i].followers;
        if (!playerAchievements[playerId]) playerAchievements[playerId] = [];
        if (!proteccionesEspeciales[playerId]) proteccionesEspeciales[playerId] = {};
        
        // Inicializar progreso de logros
        achievementsSystem.playerProgress[playerId] = {
            primer_millonario: 0,
            monopolista_digital: 0,
            superviviente: 0,
            mentor_supremo: 0,
            alpha_velocidad: 0,
            influencer_viral: 0
        };
    }
    
    // No resetear logros: al reconectar/recargar se restaura el estado
    // sincronizado y resetearlos aquí los borraba en este cliente
    
    addLogEntry('🎯 Sistemas Arroyo-Poli activados: rangos, prestigio y logros');
    console.log('✅ Sistemas Arroyo-Poli inicializados correctamente');
}

// Sistema de Rangos
function calcularRango(playerId) {
    // Rango derivado de las propiedades: sin bonificaciones al calcularlo,
    // porque se calcula al pintar en todos los clientes y un bonus ahí
    // desincronizaría el prestigio entre clientes
    var player = players[playerId - 1];
    if (!player) return 0;
    if (!Array.isArray(player.properties)) player.properties = [];
    var propiedades = player.properties.length;
    for (var i = rankSystem.ranks.length - 1; i >= 0; i--) {
        if (propiedades >= rankSystem.ranks[i].min) {
            player.rank = i;
            return i;
        }
    }
    player.rank = 0;
    return 0;
}

function getRankInfo(playerId) {
    var rankIndex = calcularRango(playerId);
    return rankSystem.ranks[rankIndex] || rankSystem.ranks[0];
}

// Sistema de Seguidores
function giveFollowers(playerId, cantidad, razon) {
    var player = players[playerId - 1];
    player.followers += cantidad;
    playerFollowers[playerId] = player.followers;
    
    playSound('good', 'gainFollowers');
    addLogEntry('📈 ' + player.name + ' ganó ' + cantidad + ' puntos de prestigio (' + razon + ')');
    
    // Verificar logro de influencer viral
    checkAchievement(playerId, 'influencer_viral', player.followers);
    
    updatePlayerDisplay();
}

function spendFollowers(playerId, cantidad, concepto) {
    var player = players[playerId - 1];
    if (player.followers >= cantidad) {
        player.followers -= cantidad;
        playerFollowers[playerId] = player.followers;
        addLogEntry('💸 ' + player.name + ' gastó ' + cantidad + ' puntos de prestigio en: ' + concepto);
        updatePlayerDisplay();
        return true;
    }
    return false;
}

function mostrarMenuSeguidores(playerId) {
    if (!playerId) playerId = idJugadorLocal() || currentPlayer;
    var player = players[playerId - 1];
    if (!player) return;
    var opciones = [];
    
    // Descuento en propiedades
    if (player.followers >= followersSystem.spendOptions.propertyDiscount.cost) {
        opciones.push({
            id: 'property_discount',
            nombre: 'Descuento 10% en Propiedades',
            precio: followersSystem.spendOptions.propertyDiscount.cost,
            descripcion: 'Próxima compra con 10% descuento'
        });
    }
    
    // Protección contra alquileres
    if (player.followers >= followersSystem.spendOptions.rentProtection.cost) {
        opciones.push({
            id: 'rent_protection',
            nombre: 'Protección Anti-Alquiler',
            precio: followersSystem.spendOptions.rentProtection.cost,
            descripcion: 'No pagas alquileres por 3 turnos'
        });
    }
    
    // Tirada extra
    if (player.followers >= followersSystem.spendOptions.extraRoll.cost) {
        opciones.push({
            id: 'extra_roll',
            nombre: 'Tirada Extra de Dados',
            precio: followersSystem.spendOptions.extraRoll.cost,
            descripcion: 'Tira dados una vez más este turno'
        });
    }
    
    // Saltar impuesto
    if (player.followers >= followersSystem.spendOptions.skipTax.cost) {
        opciones.push({
            id: 'skip_tax',
            nombre: 'Evadir Impuesto',
            precio: followersSystem.spendOptions.skipTax.cost,
            descripcion: 'No pagas el próximo impuesto'
        });
    }
    
    if (opciones.length === 0) {
        alert('❌ No tienes suficiente prestigio para ninguna opción');
        return;
    }
    
    // Mostrar menú de opciones
    mostrarPopupSeguidores(opciones, playerId);
}

// Sistema de Logros
function checkAchievement(playerId, achievementId, currentValue) {
    var achievement = achievementsSystem.achievements.find(a => a.id === achievementId);
    if (!achievement || achievement.completed) return;
    
    var player = players[playerId - 1];
    var shouldComplete = false;
    
    switch(achievementId) {
        case 'primer_millonario':
            shouldComplete = player.money >= 3000;
            break;
        case 'monopolista_digital':
            var digitalStations = 0;
            for (var i = 0; i < boardCells.length; i++) {
                if (boardCells[i].type === 'digital-station' && boardCells[i].owner === playerId) {
                    digitalStations++;
                }
            }
            shouldComplete = digitalStations >= 4;
            break;
        case 'superviviente':
            // Sobrevivir a 2 bancarrotas (la 3ª elimina: antes imposible)
            shouldComplete = (contadorBancarrotas[playerId] || 0) >= 2 && !player.bankrupt;
            break;
        case 'mentor_supremo':
            shouldComplete = player.totalMentorias >= 10;
            break;
        case 'alpha_velocidad':
            shouldComplete = player.properties.length >= 5 && player.turnsPlayed <= 10;
            break;
        case 'influencer_viral':
            shouldComplete = player.followers >= 500;
            break;
    }
    
    if (shouldComplete) {
        completeAchievement(playerId, achievement);
    }
}

function completeAchievement(playerId, achievement) {
    achievement.completed = true;
    achievement.playerId = playerId;
    
    var player = players[playerId - 1];
    if (!playerAchievements[playerId]) playerAchievements[playerId] = [];
    if (playerAchievements[playerId].indexOf(achievement.id) === -1) {
        playerAchievements[playerId].push(achievement.id);
    }
    
    playSound('good', 'achievement');
    addLogEntry('🏆 ¡' + player.name + ' logró: ' + achievement.icon + ' ' + achievement.name + '!');
    
    // Aplicar recompensa
    switch(achievement.reward.type) {
        case 'money':
            player.money += achievement.reward.amount;
            addLogEntry('💰 Recompensa: €' + achievement.reward.amount);
            break;
        case 'followers':
            giveFollowers(playerId, achievement.reward.amount, 'Logro completado');
            break;
        case 'protection':
            if (!proteccionesActivas[playerId]) {
                proteccionesActivas[playerId] = { tipo: 'negativas', cantidad: 0 };
            }
            proteccionesActivas[playerId].cantidad += achievement.reward.turns;
            addLogEntry('🛡️ Protección contra ' + achievement.reward.turns +
                ' cartas negativas');
            break;
    }
    
    updatePlayerDisplay();
    
    // Mostrar popup de logro
    setTimeout(() => {
        alert('🎉 ¡LOGRO DESBLOQUEADO!\n\n' + 
              achievement.icon + ' ' + achievement.name + '\n' + 
              achievement.description + '\n\n' + 
              '¡Recompensa recibida!');
    }, 500);
}

// Sistema de Sonidos
function playSound(category, soundType) {
    if (!soundSystem.enabled) return;
    
    var categoria = soundSystem.sounds[category];
    var sound = categoria ? categoria[soundType] : null;
    if (sound && sound.src) {
        try {
            sound.currentTime = 0; // Reiniciar sonido
            sound.play().catch(function(error) {
                console.log('Error reproduciendo sonido:', error);
            });
        } catch (error) {
            console.log('Error con el sonido:', error);
        }
    }
}

function loadSounds() {
    // Esta función se llamará cuando agregues los archivos de sonido
    // Ejemplo de cómo cargar un sonido:
    /*
    soundSystem.sounds.good.gainMoney = new Audio('sounds/gain_money.mp3');
    soundSystem.sounds.good.gainMoney.volume = 0.5;
    */
    
    console.log('🔊 Sistema de sonidos preparado. Agrega archivos en carpeta "sounds/"');
    console.log('📁 Sonidos recomendados (1-3 seg para buenos, 1-2 seg para malos, 0.5-1 seg para neutrales):');
    console.log('   BUENOS: gain_money.mp3, buy_property.mp3, achievement.mp3, rank_up.mp3');
    console.log('   MALOS: lose_money.mp3, pay_rent.mp3, bankruptcy.mp3, go_to_jail.mp3');
    console.log('   NEUTRALES: roll_dice.mp3, next_player.mp3, card_flip.mp3');
}

function toggleSound() {
    soundSystem.enabled = !soundSystem.enabled;
    addLogEntry('🔊 Sonidos: ' + (soundSystem.enabled ? 'Activados' : 'Desactivados'));
}

// Funciones del popup de seguidores
function mostrarPopupSeguidores(opciones, playerId) {
    var player = players[playerId - 1];
    var popup = document.getElementById('popup-seguidores');
    var balanceElement = document.getElementById('seguidores-balance');
    var opcionesContainer = document.getElementById('seguidores-opciones');
    
    balanceElement.textContent = 'Prestigio: ' + player.followers;
    opcionesContainer.innerHTML = '';
    
    for (var i = 0; i < opciones.length; i++) {
        var opcion = opciones[i];
        var opcionElement = document.createElement('div');
        opcionElement.className = 'seguidor-opcion';
        
        if (player.followers < opcion.precio) {
            opcionElement.classList.add('disabled');
        }
        
        opcionElement.innerHTML = 
            '<div class="seguidor-opcion-nombre">' + escapeHtml(opcion.nombre) + '</div>' +
            '<div class="seguidor-opcion-precio">💎 ' + opcion.precio + ' puntos de prestigio</div>' +
            '<div class="seguidor-opcion-descripcion">' + escapeHtml(opcion.descripcion) + '</div>';
        
        if (player.followers >= opcion.precio) {
            opcionElement.onclick = function(optionId) {
                return function() {
                    usarSeguidores(playerId, optionId);
                };
            }(opcion.id);
        }
        
        opcionesContainer.appendChild(opcionElement);
    }
    
    popup.style.display = 'flex';
}

function cerrarPopupSeguidores() {
    document.getElementById('popup-seguidores').style.display = 'none';
}

function usarSeguidores(playerId, opcionId) {
    var player = players[playerId - 1];
    if (!player) return;
    // Gastar prestigio solo en el turno de ese jugador y desde el
    // cliente que actúa por él; los efectos viven en el objeto jugador
    // para que viajen sincronizados con el resto del estado
    if (playerId !== currentPlayer || !esActorLocalDe(playerId) ||
            accionBloqueadaPorIntercambio()) {
        alert('📈 Solo puedes gastar prestigio en tu turno.');
        cerrarPopupSeguidores();
        return;
    }
    var costo = 0;
    var mensaje = '';

    switch(opcionId) {
        case 'property_discount':
            costo = followersSystem.spendOptions.propertyDiscount.cost;
            if (player.descuentoPropiedad) {
                mensaje = 'Ya tienes un descuento del 10% sin usar.';
            } else if (spendFollowers(playerId, costo, 'Descuento en propiedades')) {
                player.descuentoPropiedad = 0.1;
                mensaje = '¡Próxima compra con 10% de descuento!';
            }
            break;

        case 'rent_protection':
            costo = followersSystem.spendOptions.rentProtection.cost;
            if (spendFollowers(playerId, costo, 'Protección anti-alquiler')) {
                player.proteccionAlquilerTurnos =
                    (player.proteccionAlquilerTurnos || 0) +
                    followersSystem.spendOptions.rentProtection.turns;
                mensaje = '¡No pagas alquileres durante ' +
                    player.proteccionAlquilerTurnos + ' turno(s) tuyos!';
            }
            break;

        case 'extra_roll':
            costo = followersSystem.spendOptions.extraRoll.cost;
            if (spendFollowers(playerId, costo, 'Tirada extra')) {
                player.tiradasExtra = (player.tiradasExtra || 0) + 1;
                mensaje = '¡Tirarás otra vez al terminar esta acción!';
            }
            break;

        case 'skip_tax':
            costo = followersSystem.spendOptions.skipTax.cost;
            if (player.saltarImpuesto) {
                mensaje = 'Ya tienes un impuesto evadido sin usar.';
            } else if (spendFollowers(playerId, costo, 'Evadir impuesto')) {
                player.saltarImpuesto = true;
                mensaje = '¡No pagarás el próximo impuesto!';
            }
            break;
    }

    if (mensaje) {
        addLogEntry('✨ ' + player.name + ': ' + mensaje);
        alert('✨ ' + mensaje);
    }
    cerrarPopupSeguidores();
    updatePlayerDisplay();
}

// Funciones del popup de logros
function mostrarLogros() {
    var popup = document.getElementById('popup-logros');
    var listaElement = document.getElementById('logros-lista');
    
    listaElement.innerHTML = '';
    
    for (var i = 0; i < achievementsSystem.achievements.length; i++) {
        var logro = achievementsSystem.achievements[i];
        var logroElement = document.createElement('div');
        logroElement.className = 'logro-item';
        
        if (logro.completed) {
            logroElement.classList.add('completado');
        }
        
        var recompensaText = '';
        switch(logro.reward.type) {
            case 'money':
                recompensaText = '💰 €' + logro.reward.amount;
                break;
            case 'followers':
                recompensaText = '📈 ' + logro.reward.amount + ' puntos de prestigio';
                break;
            case 'protection':
                recompensaText = '🛡️ Protección por ' + logro.reward.turns + ' turnos';
                break;
        }
        
        var completadoPor = logro.completed ? 
            '<div class="logro-completado">✅ Completado por: ' + escapeHtml(players[logro.playerId - 1].name) + '</div>' : 
            '<div class="logro-progreso">⏳ Pendiente</div>';
        
        logroElement.innerHTML = 
            '<div class="logro-header">' +
                '<div class="logro-icon">' + escapeHtml(logro.icon) + '</div>' +
                '<div class="logro-info">' +
                    '<div class="logro-nombre">' + escapeHtml(logro.name) + '</div>' +
                    '<div class="logro-descripcion">' + escapeHtml(logro.description) + '</div>' +
                '</div>' +
            '</div>' +
            '<div class="logro-recompensa">Recompensa: ' + recompensaText + '</div>' +
            completadoPor;
        
        listaElement.appendChild(logroElement);
    }
    
    popup.style.display = 'flex';
}

function cerrarPopupLogros() {
    document.getElementById('popup-logros').style.display = 'none';
}

// Integración con funciones existentes
function updatePlayerDisplayWithRankAndFollowers() {
    // Esta función se integrará con updatePlayerDisplay existente
    for (var i = 0; i < players.length; i++) {
        var player = players[i];
        var playerId = player.id;
        
        // Actualizar rango
        calcularRango(playerId);
        
        // Verificar logros automáticamente
        checkAchievement(playerId, 'primer_millonario');
        checkAchievement(playerId, 'monopolista_digital');
        checkAchievement(playerId, 'influencer_viral');
    }
}

// Escuchar eventos de teclado
document.addEventListener('keydown', function(event) {
    if (gameState !== 'playing') return;

    // Con un popup abierto, Enter/Espacio no deben saltar el turno por detrás
    var popupAbierto = ['popup-carta', 'popup-renta', 'popup-subasta',
        'popup-opciones-casilla', 'popup-seleccion', 'popup-intercambio']
        .some(function(id) {
            var el = document.getElementById(id);
            return el && el.style.display && el.style.display !== 'none';
        });
    if (popupAbierto && (event.code === 'Enter' || event.code === 'Space')) return;

    switch(event.code) {
        case 'Space':
            event.preventDefault();
            if (!document.getElementById('roll-btn').disabled) {
                rollDice();
            }
            break;
        case 'Enter':
            event.preventDefault();
            if (!document.getElementById('next-btn').disabled) {
                nextPlayer();
            }
            break;
        case 'KeyF':
            event.preventDefault();
            if (currentPlayer && players[currentPlayer-1]) {
                mostrarMenuSeguidores(currentPlayer);
            }
            break;
        case 'KeyS':
            event.preventDefault();
            toggleSound();
            break;
    }
});

