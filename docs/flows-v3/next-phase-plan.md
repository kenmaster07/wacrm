# Flujos v3 — Plan de la siguiente fase: núcleo del editor visual

> Documento de planificación exclusivamente. No se modifica código en este archivo ni se implementa nada
> hasta recibir aprobación explícita. Alcance: **solo el editor visual** — canvas, nodos, conexiones,
> persistencia del borrador, undo/redo, autoguardado y validación en vivo. **Fuera de alcance de esta fase**
> (quedan para fases posteriores ya descritas en `implementation-plan.md`): publicar/versionar
> (`flow_versions`), el motor de ejecución que corre los nodos contra WhatsApp real, el simulador, y la
> administración completa (`/flows-v3` con KPIs/carpetas/plantillas).

## 0. Precondición de arranque (bloqueante)

Esta fase requiere que **`035_flows_v3.sql` esté aplicada** en el entorno donde se trabaje (dev/staging) —
persistencia y autoguardado no tienen sentido sin las columnas `flows.draft_graph`/`schema_version`
existiendo de verdad. **No implica aplicarla en producción.** Antes de iniciar código de esta fase:
1. Aplicar `035_flows_v3.sql` en un entorno aislado (Docker local o Supabase de staging — ver
   `rollback-procedure.md` §2 para el procedimiento).
2. Correr el checklist de `migration-review.md` §6 (RLS con 2 `account_id`) contra ese entorno.
3. Solo entonces empezar el código de esta fase.

## 1. Ruta temporal

- Reutiliza la ruta ya scaffoldeada en F0: `/flows-v3/[id]/edit`. Deja de ser un "editor de prueba" con un
  `id` fijo (`demo`) y pasa a cargar/persistir un flujo real por `id`.
- La página `/flows-v3` (placeholder de F0) gana **una única acción mínima**: el botón "Crear flujo" (hoy
  deshabilitado) se activa — `POST /api/flows-v3` con `{name}` → crea la fila (`schema_version=3`,
  `draft_graph=null`) → `router.push('/flows-v3/${id}/edit')`. Todo lo demás de la administración (KPIs,
  carpetas, tabla, plantillas) permanece fuera de alcance (es F5).
- La página del editor, al montar, hace `GET /api/flows-v3/[id]` y llama `loadGraph()` del store con el
  `draft_graph` recibido (o `null` → lienzo vacío si es un flujo recién creado).

## 2. Canvas (`@xyflow/react`)

- Base ya construida en F0 (`flow-canvas.tsx`): `<ReactFlow>` ligado al store, con `Background`
  (`BackgroundVariant.Dots`), `Controls` (zoom, fit-view) y `MiniMap`. Esta fase **no rediseña el canvas**,
  lo endurece:
  - `fitView` debe respetar el `viewport` guardado al recargar un flujo existente (no siempre re-centrar).
  - Persistir el `viewport` en `toGraph()` al autoguardar (ya soportado por el tipo `FlowV3Graph`, falta
    conectar `onMoveEnd` de React Flow → `setViewport()` del store).
  - El renderer de nodo (`FlowNodeCard`, hoy genérico) se especializa por tipo: color/ícono por `nodeType`
    (mismo sistema de color oklch que usa `shared.tsx` del editor v1, para consistencia visual), y un resumen
    de una línea del config (equivalente a `summarizeNode()` de v1) para los 6 tipos de esta fase.

## 3. Creación, movimiento y eliminación de nodos

- **Creación**: reemplazar los 4 botones rápidos de F0 por un menú "Añadir nodo" agrupado (mismo patrón ya
  corregido en el editor v1 — `DropdownMenuGroup`, no un `<div>` suelto) con los 6 tipos de esta fase.
  `addNode()` ya existe en el store; se reutiliza tal cual.
- **Movimiento**: ya soportado por `onNodesChange` (React Flow gestiona el arrastre). Falta: al soltar el
  nodo (`onNodeDragStop`), registrar UN solo paso de historial con la posición ANTERIOR al arrastre (no un
  paso por cada frame) — usar `commitHistory()` en `onNodeDragStart`, no en cada `onNodesChange`.
- **Eliminación**: ya soportada (`removeSelected()` + tecla Delete/Backspace vía `deleteKeyCode`). Se
  mantiene igual; se limpia cualquier edge colgante (ya lo hace `removeSelected()`).

## 4. Conexiones

- `onConnect` ya existe (`addEdge` + `commitHistory`). Esta fase define los **puertos exactos por tipo** (los
  6 de esta fase), usando `FlowV3Port` de `types.ts`:

  | Nodo | Puertos de salida |
  |---|---|
  | Inicio | `next` (único) |
  | Contenido | `next` (único) |
  | Menú | uno por opción (`option_id` estable, generado al crear la opción — nunca el índice) + `no_reply` |
  | Espera | modo `fixed` → `continue` (único); modo `reply` → `replied` + `timeout` |
  | Condición | `true` + `false` |
  | Finalizar | ninguno (terminal) |

- Los handles de React Flow (`sourceHandle`) usan estos ids directamente — mismo mecanismo ya implementado en
  `toGraph()`/`loadGraph()` del store (`sourcePort` ↔ `sourceHandle`).
- Sin restricción dura de conexión en la UI (se deja conectar cualquier puerto a cualquier nodo, igual que el
  editor v1) — la corrección se informa vía validación (sección 8), no se bloquea en el gesto de arrastre.

## 5. Persistencia

Nuevas rutas API (`src/app/api/flows-v3/`, mismo patrón `requireUser`/`requireOwnership` + cliente admin ya
documentado en `implementation-plan.md` §6):

| Método | Path | Body | Función |
|---|---|---|---|
| `POST` | `/api/flows-v3` | `{name}` | Crea `flows` con `schema_version=3`, `draft_graph=null`, `status='draft'` |
| `GET` | `/api/flows-v3/[id]` | — | Devuelve `{flow}` (incluye `draft_graph`) tras verificar `schema_version=3` |
| `PUT` | `/api/flows-v3/[id]` | `{name?, draft_graph}` | Guarda el grafo (autoguardado y guardado manual usan esta misma ruta) |

- El store expone `toGraph()` (ya existe) — el autoguardado y el botón "Guardar" llaman `PUT` con ese valor.
- **No se toca `flow_versions`/`publish` en esta fase** — el `draft_graph` es el único dato que se persiste.

## 6. Undo / Redo

- Ya implementado en el store de F0 (`past`/`future`, límite 100). Esta fase:
  - Conecta atajos de teclado (`Ctrl+Z` / `Ctrl+Shift+Z`, y `Cmd+Z`/`Cmd+Shift+Z` en Mac) a `undo()`/`redo()`.
  - Corrige el punto de la sección 3 (un solo snapshot por arrastre completo, no por frame).
  - Los botones ya existentes en la barra (F0) se deshabilitan cuando `past`/`future` están vacíos
    (`disabled={past.length === 0}` / `disabled={future.length === 0}`).

## 7. Autoguardado

- Hook nuevo `useAutosaveDraft(flowId)`: observa `dirty` del store; al pasar a `true`, arma un debounce
  (~1500ms) que llama `PUT /api/flows-v3/[id]` con `toGraph()` y luego `markSaved()`. Cancela el timer
  pendiente si `dirty` vuelve a activarse antes de que dispare (evita PUTs redundantes mientras el usuario
  sigue editando).
- Indicador visual en la barra superior: "Guardando…" (mientras el PUT está en vuelo) → "Guardado" (con
  timestamp relativo) — mismo patrón de UX que otros autoguardados del repo (p. ej. campos inline de
  `header.tsx` del editor v1).
- Botón "Guardar" manual dispara el mismo PUT inmediatamente (sin esperar el debounce) — para el usuario que
  quiere confirmar explícitamente.
- Guard de `beforeunload` si `dirty === true` y el autoguardado aún no confirmó (mismo patrón ya usado en
  `flow-editor-state.tsx` del editor v1).

## 8. Validación

- Función pura nueva `validateFlowV3Graph(graph): ValidationIssue[]` en `src/lib/flows-v3/validate.ts` (mismo
  shape de `ValidationIssue` que v1: `severity`, `scope`, `node_key`/`node_id`, `field`, `message` en
  español), cubriendo los 6 tipos de esta fase:
  - Exactamente un nodo `inicio`; debe tener conexión saliente.
  - Todo nodo no terminal debe tener al menos una conexión saliente (advertencia si no).
  - Menú: cada opción necesita `option_id` único y no vacío; opciones sin conectar → advertencia.
  - Espera: modo `fixed` requiere `wait_minutes > 0`; modo `reply` requiere ambos puertos (`replied`,
    `timeout`) conectados.
  - Condición: campos `subject`/`subject_key`/`operator` completos; ambos puertos (`true`, `false`) conectados.
  - Alcanzabilidad desde `entryNodeId` (BFS, igual que `reachableFromEntry` de v1) → advertencia para nodos
    inalcanzables.
- Se ejecuta en vivo (`useMemo` sobre el grafo del store, mismo patrón que `useFlowEditor()` en v1) y se
  muestra en un panel inferior fijo (mismo look que `validation-panel.tsx` de v1). **No bloquea nada todavía**
  (no hay acción "Publicar" en esta fase) — es puramente informativo, preparando el terreno para cuando la
  fase de publicación (fuera de alcance aquí) la use como gate.

## 9. Nodos iniciales de esta fase (6)

Cada uno necesita: entrada en `NODE_META`-equivalente para v3 (label/ícono/color), formulario de
configuración (inspector), y el mapeo de puertos de la sección 4.

| Nodo | Config mínima | Notas |
|---|---|---|
| **Inicio** | ninguna (solo marcador) | Único por flujo; no editable más allá de su posición |
| **Contenido** | `text` (texto simple para esta fase — la secuencia multi-bloque/rotativos del PDF de diseño es una iteración posterior de este mismo tipo, no de esta fase) | Un textarea, análogo a `send_message` de v1 |
| **Menú** | `body_text`, `options: [{option_id, label}]` | Botón "añadir opción" genera un `option_id` estable (slug del label + sufijo si hay colisión) |
| **Espera** | `wait_mode: 'fixed'\|'reply'`, `wait_minutes` (si `fixed`) | Solo el formulario/config — la ejecución real (scheduler/cron) es F2, fuera de esta fase |
| **Condición** | `subject: 'var'\|'tag'\|'contact_field'`, `subject_key`, `operator`, `value?` | Mismo shape que `ConditionNodeConfig` de v1, sin lógica de ejecución todavía |
| **Finalizar** | ninguna | Terminal, sin puertos de salida |

**Aclaración de alcance**: esta fase construye la **representación del editor** (config + puertos +
validación) de los 6 tipos. El motor que los EJECUTA contra WhatsApp real (incluido el scheduler de Espera)
es una fase posterior ya descrita en `implementation-plan.md` (F2), no parte de este documento.

## 10. Pruebas

Todas co-localizadas (`*.test.ts`, vitest, sin mocks de Supabase donde sea posible — mismo estilo que
`src/lib/flows/*.test.ts`):

- `src/components/flows-v3/use-flow-editor-store.test.ts`: addNode/updateNodeConfig/removeSelected,
  copy/paste con remapeo de ids, undo/redo (incluida la corrección de un-solo-snapshot-por-arrastre),
  `toGraph()`/`loadGraph()` round-trip (cargar un grafo y volver a serializarlo debe dar el mismo resultado).
- `src/lib/flows-v3/validate.test.ts`: un caso por regla de la sección 8 (positivo y negativo), incluida la
  alcanzabilidad.
- `src/app/api/flows-v3/route.test.ts` / `[id]/route.test.ts` (si el repo tiene precedente de tests de rutas
  API; si no, cubrir la lógica de negocio extraída a funciones puras en `lib/flows-v3/` en su lugar,
  siguiendo la misma preferencia del motor v1 por funciones puras testeables).
- Prueba manual end-to-end (no automatizada): crear un flujo, añadir los 6 tipos, conectar, recargar la
  página y confirmar que el grafo persiste tal cual.

## 11. Criterios de aceptación

- [ ] `POST /api/flows-v3` crea un flujo `schema_version=3` y redirige al editor.
- [ ] El editor carga el `draft_graph` guardado al abrir un flujo existente (posiciones, edges y viewport).
- [ ] Se pueden crear, mover y eliminar nodos de los 6 tipos desde el canvas.
- [ ] Las conexiones respetan los puertos definidos en la sección 4 (visualmente distinguibles por color/label).
- [ ] Deshacer/rehacer funciona para creación, edición de config, movimiento (un paso por arrastre) y borrado.
- [ ] El autoguardado persiste cambios ~1.5s después de la última edición, sin bloquear la interacción; el
  indicador de estado refleja "Guardando…"/"Guardado" correctamente.
- [ ] El botón "Guardar" manual persiste inmediatamente.
- [ ] Cerrar la pestaña con cambios sin guardar dispara la advertencia nativa del navegador.
- [ ] El panel de validación muestra errores/advertencias en español para cada regla de la sección 8, en
  tiempo real, sin bloquear ninguna acción.
- [ ] Recargar la página tras editar y guardar reproduce EXACTAMENTE el mismo grafo (nodos, config, edges,
  viewport) — round-trip sin pérdida.
- [ ] `npm run typecheck && npm run lint && npm run test && npm run build` limpios.
- [ ] El módulo Flujos v1 (`/flows`) sigue funcionando sin cambios — nada de esta fase lo toca.
- [ ] RLS: un usuario de la cuenta A no puede leer/editar/guardar un flujo v3 de la cuenta B (prueba con 2
  `account_id`, mismo procedimiento que `migration-review.md` §6).

## 12. Explícitamente fuera de alcance de esta fase

Publicar/versionar (`flow_versions`, `POST .../publish`), el motor de ejecución real (scheduler de Espera,
avance del run contra WhatsApp), el simulador, la administración completa de `/flows-v3` (KPIs, carpetas,
plantillas, import/export, compartir), y la secuencia multi-bloque/variantes rotativas del nodo Contenido
(queda como config `text` simple por ahora). Todo esto permanece documentado en `implementation-plan.md` para
las fases siguientes.

---

**No se inicia esta fase hasta recibir aprobación explícita.**
