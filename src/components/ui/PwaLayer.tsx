import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { applyUpdate, promptInstall, usePwa } from '../../lib/pwa'

const DISMISS_KEY = 'ticketera-install-dismissed'
const dismissed = () => { try { return localStorage.getItem(DISMISS_KEY) === '1' } catch { return false } }

/**
 * Capa PWA (01/12/2026): aviso de conexión, actualización bajo demanda e instalación discreta.
 * No cubre controles: los avisos se apilan en la parte inferior con margen de área segura y la instalación es una fila
 * propia sobre el pie de versión (el pie conserva su texto exacto).
 */
export default function PwaLayer() {
  const pwa = usePwa()
  const [busy, setBusy] = useState(false)
  const [hidden, setHidden] = useState(dismissed)
  const [iosOpen, setIosOpen] = useState(false)
  const notices = useRef<HTMLDivElement>(null)
  // Reserva al pie el alto de los avisos: así nunca tapan el pie, la instalación ni otros controles al final de la página.
  useEffect(() => {
    const el = notices.current, root = document.documentElement
    if (!el || typeof ResizeObserver === 'undefined') return
    const sync = () => root.style.setProperty('--pwa-notices-h', el.offsetHeight ? `${el.offsetHeight + 24}px` : '0px')
    const observer = new ResizeObserver(sync); observer.observe(el); sync()
    return () => { observer.disconnect(); root.style.removeProperty('--pwa-notices-h') }
  }, [])
  const showInstall = !pwa.standalone && !hidden && (pwa.canInstall || pwa.iosInstallHint)
  const update = () => { const r = applyUpdate(); setBusy(r === 'busy') }
  const close = () => { setHidden(true); try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* sin almacenamiento */ } }

  return (
    <>
      <div ref={notices} className="pwa-notices" aria-live="polite">
        {!pwa.online && (
          <p role="status" className="pwa-notice is-offline"><Icon name="alert" size={16} aria-hidden="true" />
            <span>Sin conexión. Puedes seguir viendo esta pantalla; los cambios no se guardarán hasta recuperar la conexión.</span></p>
        )}
        {pwa.online && pwa.reconnected && (
          <p role="status" className="pwa-notice is-online"><Icon name="check" size={16} aria-hidden="true" /><span>Conexión recuperada.</span></p>
        )}
        {pwa.updateReady && (
          <div role="status" className="pwa-notice is-update">
            <span>{busy ? 'Termina la operación de tarjetas en curso y vuelve a intentarlo.' : 'Hay una nueva versión de Ticketera. Actualiza cuando termines lo que estás haciendo.'}</span>
            <button type="button" className="ui-button ui-button-primary" onClick={update}>Actualizar</button>
          </div>
        )}
      </div>
      {showInstall && (
        <div className="pwa-install" data-testid="pwa-install">
          {pwa.canInstall ? (
            <button type="button" className="pwa-install-action" onClick={() => { void promptInstall() }}>
              <Icon name="download" size={14} aria-hidden="true" />Instalar Ticketera en este dispositivo
            </button>
          ) : (
            <button type="button" className="pwa-install-action" aria-expanded={iosOpen} onClick={() => setIosOpen(o => !o)}>
              <Icon name="download" size={14} aria-hidden="true" />Instalar en iPhone o iPad
            </button>
          )}
          {iosOpen && <span className="pwa-install-help">En Safari, toca Compartir y luego «Añadir a pantalla de inicio».</span>}
          <button type="button" className="pwa-install-close" aria-label="Ocultar la opción de instalación" onClick={close}>
            <Icon name="close" size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  )
}
