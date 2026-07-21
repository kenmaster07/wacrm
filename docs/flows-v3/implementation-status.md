# Flujos v3 — Estado de implementación

> Se actualiza al final de cada fase (o sub-tarea significativa). Fuente de verdad del progreso.

## Leyenda
⬜ pendiente · 🟡 en progreso · ✅ hecho (compila, lint+typecheck+tests verdes, commit)

## F0 — Andamiaje
- ✅ `docs/flows-v3/current-audit.md`
- ✅ `docs/flows-v3/implementation-plan.md`
- ✅ `docs/flows-v3/data-migration-plan.md`
- ✅ `docs/flows-v3/test-plan.md`
- ✅ `docs/flows-v3/implementation-status.md` (este archivo)
- ✅ Feature flag (`src/lib/flows-v3/feature-flag.ts`, `NEXT_PUBLIC_FLOWS_V3`)
- ✅ Migración `035_flows_v3.sql` (flow_folders, flow_versions, flow_jobs, flow_media_library, flow_triggers;
  columnas v3 en flows/flow_runs/flow_run_events; RLS `is_account_member`; idempotente). **Pendiente aplicarla en Supabase — NO aplicada aún, ver más abajo.**
  Renumerada de 032→035 tras descubrir 3 migraciones sin comitear preexistentes (032/033/034, ver `untracked-api-audit.md`);
  se fusionaron los `event_type` de `034_commerce_events.sql` en el CHECK de `flow_run_events` para no pisarlos.
- ✅ Tipos base `src/lib/flows-v3/types.ts`
- ✅ Store del editor `src/components/flows-v3/use-flow-editor-store.ts` (zustand: nodos/edges/viewport,
  undo/redo, copy/paste, selección, dirty)
- ✅ Canvas `src/components/flows-v3/flow-canvas.tsx` (React Flow ligado al store)
- ✅ Ruta `/flows-v3` (admin placeholder) + `/flows-v3/[id]/edit` (editor de prueba) + entrada de sidebar gated
- ✅ `dep` nueva: `zustand`
- ✅ Verificación: `npm run typecheck` limpio · `eslint` de v3 limpio · `npm run build` **compila** (falló solo
  al descargar Google Fonts sin red — ajeno a estos cambios; sin errores en el código de F0). Nada del módulo viejo tocado.

### Decisión de infraestructura F0
- Estado del editor: **zustand** (confirmado por el usuario).
- Estrategia de `flows`: columnas v3 aditivas + `schema_version` (1=viejo, 3=v3) en la MISMA tabla `flows`;
  CHECKs de `trigger_type`/`status`/`event_type` AMPLIADOS (retrocompatible, no rompe el módulo viejo).

### Migración 035 — ✅ APLICADA Y VALIDADA en staging (no en producción)
- Proyecto de staging creado (`wacrm-flows-v3-staging`, ref `fzwwyggthzotzsdhnlsr`, misma organización/región
  que producción) — ver `docs/flows-v3/staging-setup.md`.
- Dos incidentes de compatibilidad encontrados y resueltos SIN modificar ninguna migración histórica —
  ambos resueltos íntegramente desde `supabase/migrations/000_extensions_compat.sql` (migración nueva,
  numerada antes de 001, cero cambios a 001-035):
  1. `001` fallaba por `uuid_generate_v4()` (schema de extensiones distinto en proyectos Supabase nuevos)
     → corregido con `ALTER DATABASE ... SET search_path` + `SET search_path` de sesión.
  2. `030` fallaba por el tipo `vector`, DENTRO de una función `SECURITY DEFINER SET search_path = public`
     (el ajuste de search_path externo no le alcanza, por diseño de Postgres) → corregido reubicando la
     extensión `vector` a `public` con `ALTER EXTENSION vector SET SCHEMA public` (verificado
     `extrelocatable=true` antes de mover nada; `uuid-ossp` se dejó intacta en `extensions`).
- **Resultado: 36/36 migraciones (`000`-`035`) aplicadas en staging, sin ningún error.** Esquema verificado
  completo (tablas, columnas, índices, FKs, los 3 CHECK constraints ampliados con la unión correcta de
  valores, RLS, `is_account_member()`). `public.vector` confirmado existente y funcional.
- **RLS + CRUD validados con 2 usuarios reales y 2 `account_id` distintos — 11/11 pruebas pasaron** (crear,
  leer, actualizar `draft_graph` con nodos/conexiones, eliminar, como dueño; y bloqueo completo de lectura/
  escritura/inserción cruzada entre cuentas). Detalle en `docs/flows-v3/staging-validation.md`. Datos de
  prueba limpiados — staging queda en 0 filas.
- Producción (`zidfyknhmexwedothunu`) no fue tocada en ningún momento de todo este proceso.
- La implementación de `next-phase-plan.md` (el editor visual) **sigue sin iniciarse** — por instrucción
  explícita, pendiente de aprobación separada.

## Fase del EDITOR VISUAL (`next-phase-plan.md`) — ✅ implementada (sin comitear)
Alcance de esta fase: el editor visual funcional con persistencia, undo/redo, autoguardado y validación en
vivo para los 6 nodos base (Inicio, Contenido, Menú, Espera, Condición, Finalizar). Publicar/versionar, motor
de ejecución, simulador e IA quedan fuera (F1-F5). Todo bajo el feature flag, sin tocar Flujos v1.

Entregado:
- **Rutas API** (`src/app/api/flows-v3/`): `POST`/`GET /api/flows-v3` (crear/listar), `GET`/`PUT
  /api/flows-v3/[id]` (cargar/guardar `draft_graph`). Usan el cliente RLS (`requireRole`/`getCurrentAccount`),
  solo `schema_version=3`, validación estructural del grafo en el PUT.
- **Store** (`use-flow-editor-store.ts`, zustand): `revision` para anti-staleness, un solo paso de undo por
  arrastre, dirty solo en cambios reales (no en selección/dimensiones), `pruneDanglingEdges`.
- **Catálogo puro** (`node-catalog.ts`): meta/color/puertos tipados/resumen. **`validate.ts`**: validación en
  vivo por nodo + alcanzabilidad. Ambos con tests.
- **Canvas** (`flow-canvas.tsx`): React Flow + Background/Controls/MiniMap, renderer con puertos tipados
  (menú = uno por opción con id estable; condición sí/no; espera respondió/timeout), viewport persistido solo
  en movimiento del usuario.
- **Librería** de nodos (menú agrupado), **inspector** por tipo (6 formularios), **panel de validación**,
  **barra superior** (volver, nombre editable, estado, undo/redo, añadir nodo, indicador Guardando/Guardado/
  Error, guardar manual), **autoguardado** con debounce serial + anti-stale + aviso `beforeunload`, atajos de
  teclado (undo/redo/copy/paste/delete).
- **Páginas**: `/flows-v3` (crear + listar) y `/flows-v3/[id]/edit` (editor).
- **Tests**: `node-catalog.test.ts`, `validate.test.ts`, `use-flow-editor-store.test.ts` — **27/27 pasan**.

Verificación: `npx tsc --noEmit` limpio · `eslint` de flows-v3 limpio · `next build` **exitoso** (rutas
`/flows-v3` y `/flows-v3/[id]/edit` compiladas). **Nota**: la suite vitest completa tiene 7 fallos
PRE-EXISTENTES en tests de v1 (`currency.test.ts`, `dashboard/date-utils.test.ts`, `flows/edges.test.ts`) —
son colaterales de la traducción al español sin comitear de sesiones previas (los fuentes se tradujeron, los
tests no se actualizaron); NO los causa esta fase (mis cambios son archivos nuevos que no tocan esos módulos)
y NO se corrigen aquí (pertenecen al lote v1). Los 27 tests nuevos de flows-v3 pasan.

Pendiente de validación end-to-end contra staging (crear un flujo real, editar, recargar) — el esquema ya está
aplicado y probado en staging (RLS/CRUD 11/11). No comiteado — a la espera de aprobación.

## F1 — Núcleo + 4 nodos base + publicar/versionar
🟡 parcial — la representación en el editor de los nodos base está hecha (arriba); falta publicar/versionar
(`flow_versions`, `POST .../publish`) y el motor de ejecución v3 (fases siguientes).

## F2 — Lógica y datos
⬜ (no iniciado)

## F3 — IA
⬜ (no iniciado)

## F4 — Ventas / Pagos
⬜ (no iniciado)

## F5 — Admin completo + convergencia (absorber Automatizaciones + Keywords)
⬜ (no iniciado)

## F6 — Cutover
⬜ (no iniciado)

## Notas / decisiones pendientes
- Confirmar: `zustand` vs reducer+Context para el store del editor.
- Confirmar: Google Sheets al final / opcional.
- Confirmar: Groq como proveedor en F3.
- Confirmar: Simulador con IA/HTTP reales (rate-limited) vs. mock.
