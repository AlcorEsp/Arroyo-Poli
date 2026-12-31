# Arroyo-Poli

Juego de mesa multijugador inspirado en Arroyo de la Miel y Benalmádena.

## Jugar online

Abre [Arroyo-Poli en GitHub Pages](https://alcoresp.github.io/Arroyo-Poli/), crea una sala y comparte el código de seis caracteres.

## Identidad

- Tablero de 40 casillas con calles, monumentos, hoteles, costa y estaciones de Cercanías.
- Lugares destacados: Puerto Marina, Castillo de Colomares, Teleférico, Plaza de la Mezquita, Benal-Beach y un homenaje a Tívoli.
- La mitad superior reúne Benalmádena Pueblo y la montaña; la inferior, Arroyo de la Miel y la costa.
- Solo hay una casilla Brisa del Mar y una Levante y Obras para dar más espacio a calles locales.
- Ilustraciones originales locales, sin fotografías ni logotipos de terceros.
- Paleta mediterránea en azul marino, turquesa, coral, arena y amarillo sol.

## Mecánica especial

El Parque de la Paloma se divide en participaciones del 25 %. Varios jugadores pueden ser copropietarios y el alquiler se distribuye proporcionalmente.

- **Intercambio**: en tu turno puedes proponer dinero, propiedades y cartas guardadas a otro jugador; tu turno queda en pausa hasta que acepte, rechace o caduque la oferta (90 s online). Las propiedades con mejoras no se intercambian: vende antes las mejoras.
- **Hipotecas**: hipotecar da el 50 % del precio; deshipotecar cuesta ese importe +10 % de interés. Hipotecada no cobra alquiler ni se puede construir en ella. Las mejoras se venden por la mitad de su coste.
- **Control de turnos**: «Convenio turístico» cobra €800 y controla 1 turno de otro jugador; «Concesión excepcional» paga €2.000 y controla 2 turnos.
- **Prestigio**: los seguidores se canjean por descuento del 10 % en la próxima compra, protección anti-alquiler, tirada extra o evadir el próximo impuesto.

## Ejecutar

Sirve la carpeta con un servidor web estático y abre `index.html`. Por ejemplo:

```powershell
python -m http.server 8080
```

Después visita `http://localhost:8080`.

## Firebase

El multijugador usa el proyecto Firebase `arroyo-poli` (plan Spark): app web registrada, Realtime Database en `europe-west1`, Auth anónimo activado y las reglas de `database.rules.json` publicadas en la consola (2026-12-31). La configuración web está en `firebase-config.js`.

`database.rules.json` valida estructura, tipos y tamaños y no permite borrar una sala entera, pero las reglas publicadas aún no exigen autenticación: quien conozca el código de 6 caracteres aún puede leer y escribir esa sala. El código inicia sesión anónima (activada en la consola) con fallback seguro; el endurecimiento de reglas pendiente está descrito en [FIREBASE-AUTH.md](FIREBASE-AUTH.md). Las reglas del repo solo surten efecto cuando se despliegan en la consola de Firebase (Realtime Database → Reglas) o con `firebase deploy --only database`; despliega web y reglas coordinadamente.

La voz/vídeo WebRTC usa STUN público; tras NAT simétrica/CGNAT puede hacer falta un servidor TURN propio, configurable en `firebase-config.js` (`window.ARROYO_POLI_TURN_SERVERS`, sin credenciales en el repo).
