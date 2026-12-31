# Firebase Auth anónimo — estado y endurecimiento pendiente

Proyecto: `arroyo-poli` (Spark), Realtime Database en `europe-west1`.
Auth anónimo **ya activado** en la consola y reglas de
`database.rules.json` **ya publicadas** (2026-12-31). Queda pendiente
el paso 3: exigir `auth != null` en las reglas, probándolo antes.

El código ya intenta iniciar sesión anónima al cargar la página
(`firebase-config.js`). Si Auth no está activado en la consola, falla en
silencio y el juego sigue como antes (id de jugador aleatorio). Nada se
rompe por no activarlo, pero sin Auth, quien conozca el código de 6
caracteres de una sala puede leerla y escribir en ella: las reglas
actuales solo validan estructura y tamaños.

## 1. Activar Auth anónimo (consola) — hecho

1. Entra en https://console.firebase.google.com y abre el proyecto.
2. Menú **Authentication** → pestaña **Sign-in method**.
3. **Add new provider** → **Anonymous** → actívalo y guarda.

No hay que crear usuarios ni contraseñas: cada navegador obtiene un
`auth.uid` anónimo persistente.

## 2. Desplegar primero la web y comprobar

1. Despliega la web con este código (sin tocar las reglas todavía).
2. Crea una sala nueva y comprueba en la consola
   (**Realtime Database → Data**) que el jugador aparece con clave igual
   a su `auth.uid` y con el campo `authUid` dentro de su nodo.
3. Juega una partida de prueba completa (crear, unirse, arrancar,
   intercambiar, salir) antes de endurecer reglas.

Ojo: si un jugador borra los datos del navegador, su `auth.uid` cambia
y con reglas estrictas ya no podrá recuperar su jugador de una partida
en curso (la sesión guardada apuntaría al uid antiguo).

## 3. Endurecer las reglas (solo después del paso 2)

Objetivo: exigir `auth != null` y que cada jugador solo escriba lo suyo.
Esquema orientativo — **no lo despliegues sin probarlo antes** en el
simulador de reglas de la consola o con el emulador, porque crear,
unirse y arrancar usan transacciones sobre la raíz de la sala y un
error deja a todos fuera:

- `rooms/$roomCode` `.read`: `auth != null` y código de 6 caracteres.
- `players/$playerId` `.write`: `auth != null && $playerId === auth.uid`
  (así nadie puede suplantar ni expulsar a otro jugador).
- `webrtc/signals/$destino/$senal` `.write`: `auth != null` y el campo
  `from` de la señal debe ser `auth.uid`.
- `host` `.write`: solo si quien escribe ya es miembro de la sala
  (`data.parent().child('players').hasChild(auth.uid)`), para que la
  herencia de host siga funcionando.
- `gameData` `.write`: `auth != null` y miembro de la sala. Atar cada
  acción al turno exacto en reglas no es viable con el modelo actual de
  estado completo; la protección realista es membresía + identidad.

Despliega reglas y web **coordinadamente**: si las reglas exigen Auth
antes de que la web nueva esté publicada, los clientes viejos recibirán
`PERMISSION_DENIED` y no podrán crear ni unirse a salas.

## 4. TURN para voz/vídeo (opcional)

Sin servidor TURN, la llamada puede no conectar tras NAT simétrica o
CGNAT. En `firebase-config.js` hay un hueco comentado
`window.ARROYO_POLI_TURN_SERVERS` para poner tu servidor o proveedor
TURN. Usa credenciales efímeras si tu proveedor las ofrece y no subas
secretos al repositorio.
