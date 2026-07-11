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

### Migración 035 — estado de prueba (BLOQUEADO, no aplicada a producción)
- Entorno sin Docker y sin `psql`/Postgres local → **no se puede correr `supabase start` ni ninguna prueba
  aplicada real** en esta máquina. `supabase db push/diff/pull` requieren un proyecto vinculado o Docker local;
  ninguno disponible.
- Se hizo una **revisión estática exhaustiva** (trazado manual línea por línea contra el schema real de
  `001…034`) — ver `docs/flows-v3/migration-review.md` para el detalle y `docs/flows-v3/rollback-procedure.md`
  para el procedimiento de respaldo/reversión antes de aplicar.
- **No se ha aplicado nada a producción ni a ningún otro entorno.** Sigue pendiente de: (a) que el usuario
  habilite Docker o (b) provea un proyecto Supabase de staging, para ejecutar la prueba real con 2 `account_id`
  distintos exigida en el plan de pruebas.

## F1 — Núcleo + 4 nodos base + publicar/versionar
⬜ (no iniciado)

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
