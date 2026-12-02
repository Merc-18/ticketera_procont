# PWA-01: guía de pruebas en dispositivos físicos

Ve a la URL de la preview HTTPS (está en el PR #17) con datos móviles o Wi‑Fi.

> **Requisito previo (02/12/2026):** la preview `https://ticketera-procont-nkukol7r6-merc-18s-projects.vercel.app` está detrás de la Protección de despliegues de Vercel: sin sesión de Vercel redirige al inicio de sesión. Hasta que se habilite un acceso (decisión del propietario), estas pruebas no pueden empezar.

**Reglas de la prueba**
- Solo lectura: no crees, edites, dupliques ni borres tickets o adjuntos.
- Si inicias sesión, hazlo directamente en el teléfono. Nunca escribas contraseñas en el chat.
- Para cada paso, envía una captura o un «OK»/«Falla» con una frase.

## Android (Chrome)

1. Abre la URL en **Chrome**.
2. Al pie de la página toca **«Instalar Ticketera en este dispositivo»**. Si no aparece, usa el menú ⋮ › **Instalar aplicación**.
3. Confirma la instalación. Comprueba que el icono de Ticketera (logotipo de Procont sobre fondo azul) aparece en la pantalla de inicio.
4. Abre Ticketera **desde ese icono**.
   - ✅ No se ve la barra de direcciones de Chrome (modo app).
   - ✅ La barra de estado del teléfono no tapa la cabecera.
5. Navega: abre el portal, el acceso del equipo de TI (y, si inicias sesión, Dashboard y Boards). Abre un ticket y ciérralo **sin cambiar nada**.
   - ✅ Los botones se pulsan bien con el dedo y no hay zoom ni desplazamiento lateral.
6. Activa el **modo avión**.
   - ✅ Aparece «Sin conexión. Puedes seguir viendo esta pantalla…».
7. Con el modo avión activado, cierra la app y vuelve a abrirla desde el icono.
   - ✅ Carga la pantalla de Ticketera, no la de error de Chrome.
8. Desactiva el modo avión.
   - ✅ Aparece «Conexión recuperada» y desaparece solo.
9. Gira el teléfono a horizontal y vuelve a vertical.
   - ✅ Nada se corta ni se superpone.

## iPhone (Safari)

1. Abre la URL en **Safari**, no en Chrome: en iPhone solo Safari permite añadir apps web correctamente.
2. Al pie de la página toca **«Instalar en iPhone o iPad»**. Debe mostrar las instrucciones.
3. Toca **Compartir** (cuadrado con flecha) › **Añadir a pantalla de inicio** › **Añadir**.
4. Abre Ticketera **desde el icono**.
   - ✅ Sin barra de Safari (modo app).
   - ✅ La cabecera no queda bajo el **notch** o la isla dinámica.
   - ✅ El pie con la versión no queda bajo la **barra de inicio** inferior.
5. Toca el campo de correo del acceso del equipo de TI.
   - ✅ La página **no hace zoom**.
   - ✅ El teclado no tapa el campo ni el botón «Ingresar».
   - Cierra el diálogo sin enviar.
6. Navega como en Android, en solo lectura.
7. Activa el **modo avión**.
   - ✅ Aviso «Sin conexión».
   - Cierra la app por completo (desliza hacia arriba) y ábrela de nuevo.
   - ✅ Carga Ticketera.
8. Desactiva el modo avión.
   - ✅ «Conexión recuperada».
9. Prueba el **modo oscuro** del iPhone si lo usas: Ticketera respeta el tema elegido dentro de la app.

## Actualización (opcional, ambos dispositivos)

Si se publica una segunda preview, con la app abierta debe aparecer «Hay una nueva versión de Ticketera…» con el botón **Actualizar**. Nunca debe recargarse sola.

## Registro de evidencias

| Dispositivo | Modelo / sistema | Navegador | Pasos OK | Fallos | Fecha |
|---|---|---|---|---|---|
| Android | | Chrome | | | |
| iPhone | | Safari | | | |
