// Catálogo de colores personales (M17, 24 identificadores) y paleta ofrecida de 10 (30/11/2026). Módulo puro.
export const OWNER_COLORS = [
  { id: 'azul', label: 'Azul Procont' }, { id: 'azul-claro', label: 'Azul claro' },
  { id: 'azul-oscuro', label: 'Azul profundo' }, { id: 'azul-acero', label: 'Azul acero' },
  { id: 'celeste', label: 'Celeste' }, { id: 'celeste-claro', label: 'Celeste claro' },
  { id: 'celeste-oscuro', label: 'Cian' }, { id: 'celeste-acero', label: 'Celeste acero' },
  { id: 'dorado', label: 'Índigo' }, { id: 'dorado-claro', label: 'Violeta' },
  { id: 'dorado-oscuro', label: 'Dorado tostado' }, { id: 'dorado-ocre', label: 'Dorado ocre' },
  { id: 'ambar', label: 'Púrpura' }, { id: 'ambar-claro', label: 'Ámbar claro' },
  { id: 'ambar-oscuro', label: 'Ámbar profundo' }, { id: 'ambar-bronce', label: 'Fucsia' },
  { id: 'grafito', label: 'Grafito' }, { id: 'grafito-claro', label: 'Grafito claro' },
  { id: 'grafito-oscuro', label: 'Grafito oscuro' }, { id: 'grafito-humo', label: 'Grafito humo' },
  { id: 'pizarra', label: 'Pizarra' }, { id: 'pizarra-claro', label: 'Pizarra claro' },
  { id: 'pizarra-oscuro', label: 'Pizarra oscuro' }, { id: 'pizarra-acero', label: 'Azul petróleo' },
] as const
export type OwnerColorId = typeof OWNER_COLORS[number]['id']

/**
 * Paleta ofrecida (30/11/2026): 10 colores claramente distintos, sin amarillo, rojo ni verde (Azul Procont, Celeste,
 * Cian, Azul petróleo, Índigo, Violeta, Púrpura, Fucsia, Grafito y Pizarra). Para no migrar ni reiniciar preferencias se
 * conservan los 10 identificadores que el servidor ofrece desde M18 (20261124000100); solo cambian su color (index.css)
 * y su nombre visible. Por eso algunos identificadores históricos no coinciden con su nombre (p. ej. `dorado` = Índigo).
 * Los otros 14 identificadores siguen siendo válidos para PINTAR una asignación previa, pero no se ofrecen.
 * Una prueba unitaria compara esta lista con la del servidor. Métricas ΔE2000 en docs/validation/owner-palette-20261130.
 */
export const OWNER_PALETTE: readonly OwnerColorId[] = [
  'azul', 'celeste', 'celeste-oscuro', 'pizarra-acero', 'dorado', 'dorado-claro', 'ambar', 'ambar-bronce', 'grafito', 'pizarra',
]
export const OWNER_PALETTE_SIZE = OWNER_PALETTE.length
const OFFERED = new Set<string>(OWNER_PALETTE)
export const isOfferedColor = (color: string | null | undefined) => !!color && OFFERED.has(color)
export const ownerColorLabel = (color: string | null | undefined) => OWNER_COLORS.find(c => c.id === color)?.label ?? null
/** Colores de la paleta ofrecida que nadie más tiene asignados. */
export const availableColors = (assignments: Record<string, string>, userId: string) =>
  OWNER_PALETTE.filter(c => !Object.entries(assignments).some(([id, color]) => color === c && id !== userId))
