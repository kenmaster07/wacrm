# Auditoría de carpetas/archivos sin rastrear (solo lectura)

> **Corrección posterior**: la sección 5 de este documento calificó `flow_follow_up_jobs` (033) y
> `commerce_events` (034) como "huérfanas" basándose solo en buscar el NOMBRE de la tabla en `src/`. Una
> revisión más profunda (buscando los VALORES de `event_type` que usan, no solo el nombre de tabla) encontró
> que SÍ están activamente consumidas por `src/lib/flows/engine.ts`, `src/app/api/flows/cron/route.ts` y
> `src/app/api/whatsapp/webhook/route.ts` (los tres ya modificados, sin comitear). Ver el análisis correcto y
> completo en `docs/flows-v3/migrations-032-035-audit.md` §2-3 — ese documento reemplaza esta conclusión
> puntual; el resto de este archivo (clasificación de las 3 carpetas API, formato/contratos) sigue vigente.

> Revisión de solo lectura, sin modificar ni comitear nada de lo aquí descrito. Objetivo: determinar a qué
> pertenece cada pieza (módulo legacy v1, Flujos v3, u otro trabajo), y documentar sus contratos, dependencias
> y estado de wiring antes de decidir qué hacer con ellas.

## 1. Resumen ejecutivo
Las 3 carpetas solicitadas (`.../flows/[id]/duplicate`, `.../flows/[id]/export`, `.../media-assets`)
pertenecen al **módulo Flujos v1 (legacy)** — son mejoras incrementales al editor/lista actuales, NO parte de
Flujos v3. Están completas, siguen las convenciones del repo y (con una excepción) funcionarían si se
comitean. Al investigar el porqué de su existencia se descubrió algo más importante: **hay 3 migraciones SQL
adicionales sin comitear** (`032_media_assets.sql`, `033_flow_follow_up_jobs.sql`, `034_commerce_events.sql`)
de ese mismo trabajo previo, y **2 de los 3 archivos de librería que Flujos v3 planea reutilizar
(`src/lib/ai/payment-proof.ts`, `src/lib/ai/audio-transcription.ts`, `src/lib/commerce/`) también están sin
comitear** — no son parte de un baseline estable, sino del mismo lote de trabajo no revisado.

## 2. `src/app/api/flows/[id]/duplicate/route.ts`
- **Pertenece a**: Flujos v1 (legacy). Usa exclusivamente el schema v1: `flows.entry_node_id`,
  `flows.fallback_policy`, `flow_nodes.{node_key,node_type,config,position_x,position_y}`.
- **Llamado desde**: `src/app/(dashboard)/flows/page.tsx` → `handleDuplicate()` (botón "Duplicar" en la
  lista de flujos vieja), vía `POST /api/flows/${flow.id}/duplicate`.
- **Auth/contrato**: patrón estándar del módulo (`createClient()` RLS para verificar visibilidad del flujo →
  `supabaseAdmin()` para la escritura real). `account_id` se copia del original (`original.account_id`),
  correcto para multi-tenancy. Sin body; `POST`, `201` con `{flow}` o error.
- **Dependencias de esquema**: NINGUNA migración nueva requerida — solo lee/escribe tablas v1 ya existentes
  (`flows`, `flow_nodes`). **Funcionaría hoy mismo si se comitea**, sin aplicar ninguna migración.
- **Rollback en caso de fallo de nodos**: si falla la inserción de `flow_nodes`, borra el `flows` recién
  creado (mismo patrón que `POST /api/flows` con `template_slug`, ya auditado en `current-audit.md`).
- **Validación**: básica (delegada a las constraints de DB); no valida el `id` con Zod, pero sigue el mismo
  nivel de validación que el resto de rutas de Flujos v1 auditadas.

## 3. `src/app/api/flows/[id]/export/route.ts`
- **Pertenece a**: Flujos v1 (legacy). Mismo schema v1.
- **Llamado desde**: `src/app/(dashboard)/flows/page.tsx` → `handleExport()` (botón "Exportar"), vía
  `GET /api/flows/${flow.id}/export`, descarga un `.json` (`Content-Disposition: attachment`).
- **Auth/contrato**: solo cliente RLS (`createClient()`), sin cliente admin — de solo lectura, correcto.
  Formato versionado explícito: `{schema: 'wacrm.flow.export.v1', exported_at, flow: {...}, nodes: [...]}`.
- **Dependencias de esquema**: ninguna nueva. Funciona hoy mismo si se comitea.
- **Relevancia para v3**: el `data-migration-plan.md` de v3 ya contempla un endpoint de export/import propio
  (`/api/flows-v3/import`, `GET .../[id]/export`) — el formato `wacrm.flow.export.v1` de este archivo es un
  precedente útil a considerar (versionar el propio como `wacrm.flow.export.v3` o similar), pero son rutas y
  módulos distintos; no hay colisión de paths (`/api/flows/...` vs `/api/flows-v3/...`).

## 4. `src/app/api/media-assets/route.ts`
- **Pertenece a**: Flujos v1 (legacy), como soporte de una mejora al picker de multimedia.
- **Llamado desde**: `src/components/flows/forms/node-config-form.tsx` (el formulario de configuración del
  nodo `send_media` en el editor v1) — sube (`POST`) y busca (`GET` con `type`/`q`) assets reutilizables.
- **Auth/contrato**: usa `getCurrentAccount()` / `requireRole('agent')` de `src/lib/auth/account.ts` — **un
  patrón YA establecido y comiteado**, usado también por `account/*`, `ai/*`, `whatsapp/config`,
  `automations/engine` (confirmado por grep). No es un patrón inventado por este trabajo suelto; es
  consistente con el resto del repo, solo que distinto al `requireUser/requireOwnership` que usa
  específicamente el módulo `flows/*` (ambos coexisten hoy en el repo).
- **Validación**: `cleanString()` con límites de longitud explícitos por campo, `MEDIA_TYPES` como allow-list
  (`image|video|audio|document`), rechaza si falta `bucket`/`public_url`/`filename`/`media_type` válido.
  Deduplicación por `(account_id, bucket, storage_path)` antes de insertar.
- **⚠️ Dependencia de esquema FALTANTE**: esta ruta consulta la tabla `media_assets`, que **solo existe** en
  `supabase/migrations/032_media_assets.sql` — migración también sin comitear/sin aplicar. **Si esta ruta se
  despliega sin aplicar esa migración, todo `GET`/`POST` fallará con un error de Postgres "relation
  media_assets does not exist".** No usable de forma aislada del resto del lote.

## 5. Hallazgo adicional: migraciones huérfanas sin comitear (032–034)
Encontradas al investigar de dónde viene `media_assets`. Las tres tienen fecha de archivo **2026-07-06**,
anteriores al inicio de esta conversación sobre Flujos v3 — son de una sesión/trabajo previo distinto.

| Migración | Tabla | ¿Referenciada desde `src/`? | Conclusión |
|---|---|---|---|
| `032_media_assets.sql` | `media_assets` | ✅ Sí — `src/app/api/media-assets/route.ts` | Legacy v1, funcional, falta comitear+aplicar |
| `033_flow_follow_up_jobs.sql` | `flow_follow_up_jobs` | ❌ No, cero referencias en `src/` | **Huérfana** — schema sin ningún código que la use |
| `034_commerce_events.sql` | `commerce_events` (+ amplía `flow_run_events_event_type_check`) | ❌ No, cero referencias en `src/` | **Huérfana** — el comentario del propio archivo dice "Step 6... Step 9 puede consumir esto", confirmando que es un paso intermedio de un plan mayor que nunca se completó |

`commerce_events` NO es usada por `src/lib/commerce/sales.ts` (`upsertCommerceDeal`) — ese archivo solo toca
la tabla `deals` (del módulo Pipelines, migración 001/002). Son dos piezas de "capa de comercio" no conectadas
entre sí todavía.

**Colisión real detectada y corregida**: `034_commerce_events.sql` hace `DROP CONSTRAINT` + `ADD CONSTRAINT`
sobre `flow_run_events_event_type_check`, EL MISMO constraint que mi migración de Flujos v3 también necesitaba
tocar. Mi migración se renumeró de `032_flows_v3.sql` a **`035_flows_v3.sql`** y fusiona los 3 valores de
evento de 034 en su propio CHECK para que ambas cadenas puedan coexistir sin pisarse — ver
`migration-review.md` §4 para el detalle.

## 6. Hallazgo adicional: los "servicios reutilizables" de la auditoría inicial también están sin comitear
En `current-audit.md` (escrito antes de este chequeo) se documentó `src/lib/ai/payment-proof.ts`,
`src/lib/ai/audio-transcription.ts` y `src/lib/commerce/sales.ts` como "backend ya existente y reutilizable"
para los nodos de Validación de Pago / transcripción / Entrega de v3. Eso sigue siendo funcionalmente correcto
(los archivos existen, tienen lógica completa, y `src/app/api/whatsapp/webhook/route.ts` — que SÍ está
modificado, no solo nuevo — ya los importa y los usa en el flujo real de mensajes entrantes). La corrección
necesaria es de **encuadre, no de hecho**: no son parte de un baseline comiteado y estable — son del MISMO
lote de trabajo suelto que las 3 carpetas API y las 3 migraciones. Si ese lote se descarta alguna vez sin
revisión, el webhook de WhatsApp (ya modificado) dejaría de compilar por imports rotos. Esto no cambia el plan
de v3 (seguir reutilizándolos sigue siendo la decisión correcta), pero sí significa que ese lote de trabajo
debe tratarse como una unidad al decidir si se comitea, revisa o descarta — no se puede quedar
"parcialmente sin comitear" sin arriesgar el webhook.

## 7. Conclusión y recomendación
- Las 3 carpetas pedidas + las 3 migraciones + los 3 archivos de `lib/ai`/`lib/commerce` son **un solo lote de
  trabajo previo, coherente y mayormente terminado, del módulo Flujos v1 (legacy) y capacidades adyacentes de
  IA/comercio** — NO son parte de Flujos v3 y no se tocaron ni se incluyen en el commit de F0.
- Recomendación (no ejecutada, pendiente de tu decisión): revisar y comitear ese lote por separado, ANTES o
  en paralelo a Flujos v3, con su propio mensaje de commit — probablemente algo como
  `feat(flows): media library, duplicate/export, payment proof + audio transcription`. Aplicar sus 3
  migraciones (032-034) requiere la misma disciplina de prueba que `035_flows_v3.sql` (respaldo, entorno
  aislado, verificación de RLS) — ver `rollback-procedure.md`, cuyo procedimiento aplica igual a esas tres.
- `flow_follow_up_jobs` y `commerce_events` (huérfanas) valen una decisión explícita tuya: completarlas
  (escribir el código que las use), o eliminarlas si ya no son el camino elegido — no se tocaron aquí.
