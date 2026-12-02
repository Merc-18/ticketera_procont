# PWA-01: reversión de emergencia

Retirar la PWA no basta con quitar el código: un Service Worker ya instalado sigue sirviendo su caché hasta que el navegador recibe un `/sw.js` distinto. Por eso la reversión publica siempre un **SW de retiro** (`scripts/pwa-rollback/sw.js`).

El SW de retiro:
- se activa sin esperar;
- borra todas las cachés `ticketera-*` y se da de baja;
- no tiene manejador `fetch`, así que nada vuelve a servirse desde caché;
- **no recarga ni navega** las pestañas abiertas, que siguen funcionando con lo que ya cargaron. Su próxima carga va directa a la red.

## Opción A: sin revertir código (recomendada, minutos)

1. En Vercel, añadir la variable de entorno `TICKETERA_PWA_ROLLBACK=1` al entorno afectado (Production o Preview).
2. Volver a desplegar el mismo commit.
3. Con esa variable, `vite.config.ts` escribe el SW de retiro en `dist/sw.js` y la app compila con `__PWA_ENABLED__ = false`: no registra ningún SW y pide al navegador el `/sw.js` de retiro.
   - Las cachés se borran solo cuando el SW de retiro está activo o ya se dio de baja.
   - Si `/sw.js` no se puede descargar, o aún llega el SW anterior (p. ej. una caché HTTP intermedia), **no** se da de baja: el SW anterior seguiría interceptando la página. Reintenta al volver la red, al mostrarse la pestaña y cada minuto.
4. Para volver a activar la PWA: quitar la variable y desplegar de nuevo.

## Opción B: revertir el merge del PR #17

1. `git revert -m 1 <merge>` sobre `main`.
2. **Antes de publicar el revert**, copiar `scripts/pwa-rollback/sw.js` a `public/sw.js` y conservar en `vercel.json` la cabecera `Cache-Control: no-cache` de `/sw.js`.
3. Sin ese archivo, los dispositivos que ya instalaron la PWA seguirían usando el SW antiguo.

## Verificación

- En DevTools › Application, `Service Workers` aparece vacío y `Cache Storage` no tiene entradas `ticketera-*`.
- Las pruebas automáticas de rollback (`tests/ui/pwa.ui.test.mjs`) usan builds de producción reales. Cubren:
  - la actualización;
  - la navegación;
  - `/sw.js` caído;
  - `/sw.js` sin cambiar.
- La reversión no toca Supabase, datos ni sesiones: la PWA nunca guardó datos privados en Cache Storage.
