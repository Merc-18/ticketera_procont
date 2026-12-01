# Segunda iteración — galería visual

Antes: capturas conservadas del head auditado `cb71e09` (selector nativo). Después: lista de casillas en la corrección de PR #16. Chromium real y datos ficticios; no es producción. Los recortes de diálogos mantienen el viewport indicado, aunque el panel mide menos que la pantalla.

| Tema / viewport | Antes | Después: lista de casillas | Tarjetas compactas conservadas |
| --- | --- | --- | --- |
| light · 320px | [Ver](screenshots/before-manual-light-320.png) | [Ver](screenshots/after-manual-light-320.png) | [Ver](screenshots/after-light-320-active.png) |
| light · 390px | [Ver](screenshots/before-manual-light-390.png) | [Ver](screenshots/after-manual-light-390.png) | [Ver](screenshots/after-light-390-active.png) |
| light · 834px | [Ver](screenshots/before-manual-light-834.png) | [Ver](screenshots/after-manual-light-834.png) | [Ver](screenshots/after-light-834-active.png) |
| light · 1440px | [Ver](screenshots/before-manual-light-1440.png) | [Ver](screenshots/after-manual-light-1440.png) | [Ver](screenshots/after-light-1440-active.png) |
| dark · 320px | [Ver](screenshots/before-manual-dark-320.png) | [Ver](screenshots/after-manual-dark-320.png) | [Ver](screenshots/after-dark-320-active.png) |
| dark · 390px | [Ver](screenshots/before-manual-dark-390.png) | [Ver](screenshots/after-manual-dark-390.png) | [Ver](screenshots/after-dark-390-active.png) |
| dark · 834px | [Ver](screenshots/before-manual-dark-834.png) | [Ver](screenshots/after-manual-dark-834.png) | [Ver](screenshots/after-dark-834-active.png) |
| dark · 1440px | [Ver](screenshots/before-manual-dark-1440.png) | [Ver](screenshots/after-manual-dark-1440.png) | [Ver](screenshots/after-dark-1440-active.png) |

[Selección con teclado y contador singular](screenshots/after-checkbox-selection-dark-320.png). [Confirmación de duplicación, móvil](screenshots/after-duplicate-light-320-panel.png). [Comentarios como historia del origen](screenshots/after-copied-comments-dark-390.png).

Inspección: las casillas conservan selección por clic/toque y Espacio; el foco es visible; los nombres largos se ajustan. La lista es desplazable a 320px y no invade el contador ni el pie. Se conservan las tarjetas sin nombres duplicados, checkbox permanente ni acciones secundarias. El tablero requiere desplazamiento horizontal entre columnas, como en el diseño aprobado.
