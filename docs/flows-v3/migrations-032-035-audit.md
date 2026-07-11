# Auditoría de la cadena de migraciones 032 → 035

> Revisión final enfocada exclusivamente en `032_media_assets.sql`, `033_flow_follow_up_jobs.sql`,
> `034_commerce_events.sql` y `035_flows_v3.sql`. Ninguna se aplicó. No se ejecutó `db push` ni SQL alguno
> contra ningún entorno — todo lo de abajo es lectura (archivos SQL, código TypeScript, y una prueba de
> existencia de tablas/columnas vía `SELECT ... LIMIT 1` de solo lectura contra producción).

## 0. Verificación del estado remoto (antes de auditar cada archivo)

No tengo acceso de solo lectura a `supabase_migrations.schema_migrations` (la tabla que usa el CLI para
llevar el historial): no hay `DATABASE_URL` en `.env.local`, no hay `SUPABASE_ACCESS_TOKEN`, el proyecto no
está vinculado (`supabase link`) y no hay Docker/`psql` para una conexión directa — `supabase_migrations` es
un schema interno que PostgREST no expone.

**Alternativa usada (sí disponible, sí de solo lectura):** consulté PostgREST directamente
(`SELECT ... LIMIT 1` vía el cliente REST con la service-role key, mismo método ya usado antes en esta sesión
para leer el flujo "Menú de bienvenida") contra cada tabla y columna nueva de las 4 migraciones. Resultado:

```
NO EXISTE | media_assets (032)
NO EXISTE | flow_follow_up_jobs (033)
NO EXISTE | commerce_events (034)
NO EXISTE | flow_folders / flow_versions / flow_jobs / flow_media_library / flow_triggers (035)
NO EXISTE | flows.schema_version / flows.draft_graph / flow_runs.flow_version_id (columnas de 035)
```

**Conclusión**: ninguna de las 4 migraciones está aplicada en producción, ni total ni parcialmente. Esto
responde directamente la pregunta 4d para las cuatro.

## 1. `032_media_assets.sql`

1. **Crea**: tabla `media_assets` (FK a `accounts`, `auth.users`); 3 índices (2 normales + 1 único parcial);
   trigger `set_updated_at`; RLS habilitada + 4 políticas (select/insert/update/delete).
2. **Depende de**: `accounts` (017), `auth.users`, `update_updated_at_column()` (001), `is_account_member()`
   (017). No depende de 033/034/035.
3. **Modifica objetos existentes**: NINGUNO. Creación pura, autocontenida.
4. **Ejecutable en**:
   - a) Base limpia (solo extensiones): ❌ falla — necesita `accounts` (017).
   - b) Base con 001-031: ✅ sí.
   - c) Base con 032-034 ya aplicadas (reejecución): ✅ sí, idempotente (`IF NOT EXISTS` / `DROP...IF EXISTS`+`CREATE`).
   - d) Aplicación parcial: recuperable — cada objeto usa la guarda idempotente correspondiente.
5. **Código TypeScript que la consume HOY**: `src/app/api/media-assets/route.ts` (GET/POST), llamado desde
   `src/components/flows/forms/node-config-form.tsx` (picker de multimedia del nodo `send_media`, editor v1).
   **Activamente usada, no huérfana.**
6. **¿Huérfana/incompleta/infraestructura futura?**: NO — está completamente wireada y funcional en el
   editor v1 actual (solo le falta la migración aplicada para funcionar en producción).
7. **Recomendación**: conservar. Pertenece al módulo **Flujos v1 (legacy)**, no a v3. Excluir de esta rama;
   comitear por separado una vez revisada.
8-9. No aplica (no toca el constraint compartido).

## 2. `033_flow_follow_up_jobs.sql`

1. **Crea**: tabla `flow_follow_up_jobs` (FK a `accounts`, `flows`, `flow_runs`, `auth.users`, `contacts`,
   `conversations`); 3 índices (1 parcial por `run_at` pendiente, 1 normal, 1 único parcial "un job activo
   por run"); trigger `set_updated_at`; RLS habilitada + 1 política SELECT (escrituras solo `service_role`,
   igual que `automation_pending_executions`).
2. **Depende de**: `accounts`, `flows`, `flow_runs` (010), `contacts`/`conversations` (001),
   `update_updated_at_column()` (001), `is_account_member()` (017). No depende de 032 ni 034.
3. **Modifica objetos existentes**: NINGUNO. Creación pura.
4. **Ejecutable en**:
   - a) Limpia: ❌ falla (necesita `flows`/`flow_runs`/`contacts`/`conversations`/`accounts`).
   - b) 001-031: ✅ sí.
   - c) 032-034 aplicadas: ✅ sí, independiente de 032 y 034.
   - d) Parcial: recuperable, mismo patrón idempotente.
5. **Código TypeScript que la consume HOY** — ⚠️ **corrección respecto a la auditoría previa**: mi primer
   chequeo (búsqueda del nombre de tabla) dio cero resultados y concluí "huérfana". Una búsqueda más profunda
   (los valores de `event_type`, no solo el nombre de tabla) encontró que **SÍ está activamente wireada**:
   - `src/lib/flows/engine.ts` (motor v1, ya modificado sin comitear, 1375 líneas — creció ~258 líneas):
     `resolveFollowUpConfig()` lee `flows.trigger_config.follow_up`; `scheduleFollowUpJob()` (línea 609)
     inserta en `flow_follow_up_jobs`, llamada desde `startNewRun()` (línea 1351) al iniciar cada run.
     `detectSaleSignal()` (línea 155, exportada) detecta intención de compra en el texto entrante;
     `recordSaleSignal()` (línea 646) cancela (`status='skipped'`) los follow-ups pendientes de ese run
     cuando detecta una señal de venta.
   - `src/app/api/flows/cron/route.ts` (cron v1, ya modificado): procesa `flow_follow_up_jobs` vencidos,
     envía el mensaje vía `engineSendText`, actualiza `status` a `sent`/`failed`.
   - `src/app/(dashboard)/flows/[id]/runs/page.tsx` (visor de runs v1, ya modificado): tiene colores/etiquetas
     para mostrar estos eventos en el timeline.
6. **¿Huérfana/incompleta/infraestructura futura?**: **NO es huérfana.** Es la mitad-esquema de una
   funcionalidad v1 completa y terminada (reenganche automático dentro de la ventana de 24h de WhatsApp),
   cuya mitad-código YA está escrita y modificada en disco, solo bloqueada por la migración sin aplicar.
7. **Recomendación**: conservar — es trabajo real y sustancial, no descartable. Pertenece a **Flujos v1**, NO
   a Flujos v3 (está acoplada directamente a `flow_runs`/`flows` legacy, no al modelo versionado de v3).
   **No integrar dentro de v3**: v3 ya tiene su propio mecanismo equivalente (nodo "Espera"/"Remarketing" +
   tabla `flow_jobs` sobre el modelo versionado) — son dos soluciones al mismo problema en dos generaciones
   de esquema distintas; fusionarlas ahora sería prematuro y fuera de alcance de F0. Excluir de esta rama;
   comitear el conjunto v1 completo (033 + engine.ts + cron/route.ts + runs/page.tsx) por separado.
8-9. No aplica directamente (033 no toca el constraint compartido — el que lo toca es 034).

## 3. `034_commerce_events.sql`

1. **Crea**: tabla `commerce_events` (FK a `accounts`, `contacts`, `conversations`, `flows`, `flow_runs`); 2
   índices; RLS habilitada + 1 política SELECT. **Además**: `DROP CONSTRAINT` + `ADD CONSTRAINT` sobre
   `flow_run_events_event_type_check` (tabla EXISTENTE desde 010), ampliando el conjunto de valores.
2. **Depende de**: `accounts`, `contacts`, `conversations`, `flows`, `flow_runs`, `flow_run_events` (todas de
   001/010), `is_account_member()` (017). Sin FK hacia `flow_follow_up_jobs` — sin dependencia SQL dura de
   032/033, aunque los 3 valores de evento que agrega (`follow_up_sent`, `follow_up_failed`) están
   conceptualmente ligados al mecanismo de 033.
3. **Modifica objetos existentes**: **SÍ** — `flow_run_events_event_type_check` (la única de las 4
   migraciones, junto con 035, que toca un constraint preexistente).
4. **Ejecutable en**:
   - a) Limpia: ❌ falla.
   - b) 001-031: ✅ sí.
   - c) 032-034 aplicadas (o solo 032/033 aplicadas antes): ✅ sí, sin dependencia dura de ninguna.
   - d) Parcial: recuperable (el `ALTER TABLE ADD CONSTRAINT` es una sola sentencia atómica en Postgres).
5. **Código TypeScript que la consume HOY** — misma corrección que en 033:
   - La TABLA `commerce_events` en sí: usada por `recordSaleSignal()` en `engine.ts` (línea 652, INSERT
     directo). **No huérfana tampoco.**
   - Los 3 valores de `event_type` que agrega (`follow_up_sent`, `follow_up_failed`, `sale_detected`): los
     tres están siendo escritos activamente — `sale_detected` en `engine.ts:677`, `follow_up_sent`/
     `follow_up_failed` en `cron/route.ts:208`/`217`.
   - `src/lib/commerce/sales.ts` (`upsertCommerceDeal`, también sin comitear) es llamada desde
     `recordSaleSignal()` en `engine.ts` Y directamente desde `src/app/api/whatsapp/webhook/route.ts`
     (ya modificado) para el flujo de comprobante de pago aprobado — es la misma pieza de "detección
     comercial" pero por dos disparadores distintos (palabra clave en el texto vs. imagen de comprobante).
6. **¿Huérfana/incompleta/infraestructura futura?**: **NO.** Igual que 033: schema completo, código consumidor
   completo y ya modificado, bloqueado únicamente por la migración sin aplicar. El comentario del archivo
   ("Step 6... Step 9 puede consumir esto") describe una fase POSTERIOR no construida (crear deals de
   pipeline automáticamente a partir de `commerce_events`), pero el registro del evento en sí ya está
   terminado y en uso — la parte "Step 9" es la única genuinamente futura/no construida.
7. **Recomendación**: conservar, junto con 033 (mismo lote: `engine.ts`/`cron/route.ts` mezclan ambas
   funcionalidades en las mismas funciones). Pertenece a **Flujos v1 (legacy)**. Excluir de esta rama; el
   valor de sus 3 `event_type` ya se fusionó de forma segura dentro de `035_flows_v3.sql` (ver §4).
8. **Valores exactos que 034 fija en el constraint compartido**:
   ```
   started, node_entered, message_sent, reply_received, fallback_fired,
   handoff, timeout, error, completed,                    -- (9 valores v1 originales de 010)
   follow_up_sent, follow_up_failed, sale_detected         -- (3 valores nuevos de 034)
   ```
   Total: 12 valores.
9. Ver §4 (comparación completa con 035).

## 4. `035_flows_v3.sql`

1. **Crea**: `flow_folders`, `flow_versions`, `flow_jobs`, `flow_media_library`, `flow_triggers` (5 tablas
   nuevas, con sus índices/RLS/políticas); columnas nuevas en `flows` (`schema_version`, `folder_id`,
   `whatsapp_config_id`, `draft_graph`, `is_shared`, `share_slug`, `migrated_from_legacy_id`,
   `published_version_id`) y en `flow_runs` (`flow_version_id`, `current_node_id`, `retry_count`,
   `last_error`); 2 FKs diferidas (`flows.folder_id`→`flow_folders`, `flows.published_version_id`→
   `flow_versions`) vía bloques `DO $$` condicionales; 1 entrada en la publicación `supabase_realtime`.
2. **Depende de**: `accounts`, `whatsapp_config`, `flows`, `flow_runs`, `flow_run_events` (todas de
   001/010/031), `is_account_member()` (017). **Sin dependencia SQL dura de 032/033/034** — no referencia
   `media_assets`, `flow_follow_up_jobs` ni `commerce_events` en ningún FK ni consulta. La única relación es
   que su propia versión del CHECK compartido (bloque 5) INCLUYE los 3 valores que 034 también define, para
   que el resultado final sea el mismo sin importar si 034 se aplicó o no antes.
3. **Modifica objetos existentes**: `flows_trigger_type_check` (amplía con `ai_intent`, `catch_all`),
   `flow_runs_status_check` (amplía con `paused`, `canceled`, `dead_letter`),
   `flow_run_events_event_type_check` (amplía con los 8 valores v3 + fusiona los 3 de 034).
4. **Ejecutable en**:
   - a) Limpia: ❌ falla (necesita 001/010/017/031).
   - b) 001-031: ✅ sí — **035 NO requiere que 032/033/034 se hayan aplicado**, a pesar de que el
     comentario del archivo lo describe como "precondición". Corrección de esa nota: es una precondición
     **para preservar los 3 valores de 034 en el resultado final**, no una dependencia SQL real — si 032-034
     nunca se aplican, 035 igual se ejecuta sin error, y esos 3 valores quedan simplemente inertes en el CHECK.
   - c) 032-034 ya aplicadas: ✅ sí — resultado: unión completa de valores (ver §4 tabla de abajo).
   - d) Parcial: recuperable, mismo patrón idempotente en todos sus bloques; los `DO $$` de FK usan
     `information_schema.table_constraints` para no duplicar.
5. Cubierto en el resto del documento (es la migración de este trabajo).
6. No aplica (no es huérfana ni legacy — es el trabajo activo de esta rama).
7. **Recomendación**: **conservar e incluir en el commit de F0 de esta rama** (`flows-v3`), tal como está.
8. **Valores que 035 fija en el constraint compartido**:
   ```
   started, node_entered, message_sent, reply_received, fallback_fired,
   handoff, timeout, error, completed,                                    -- v1 (9, de 010)
   payment_checked, ai_generated, http_called, job_scheduled,
   remarketing_stage, canceled, retried, dead_letter,                     -- v3 (8, de este archivo)
   follow_up_sent, follow_up_failed, sale_detected                        -- de 034 (3)
   ```
   Total: 20 valores.
9. **Confirmación explícita — 035 NO elimina valores previos ni restringe el esquema**:
   - Los 9 valores originales de 010 (`started`…`completed`): **todos presentes** en el CHECK de 035. ✅
   - Los 3 valores agregados por 034 (`follow_up_sent`, `follow_up_failed`, `sale_detected`): **todos
     presentes** en el CHECK de 035. ✅
   - 035 solo AGREGA (los 8 valores v3). El conjunto final es un **superconjunto estricto** de cualquiera de
     los dos conjuntos anteriores (el de 010 solo, o el de 034). El CHECK resultante es **menos restrictivo**,
     nunca más. Mismo razonamiento aplica a `flows_trigger_type_check` y `flow_runs_status_check`: ninguna de
     las 032/033/034 los toca, y 035 solo añade valores a los originales de 010 en ambos casos.

## 5. Matriz de compatibilidad y orden de ejecución

| Migración | Depende (SQL duro) de | Toca objeto compartido | Puede aplicarse sola | Orden requerido |
|---|---|---|---|---|
| `032_media_assets.sql` | 001, 017 | — | ✅ Sí, en cualquier momento tras 001-031 | Ninguno respecto a 033/034/035 |
| `033_flow_follow_up_jobs.sql` | 001, 010, 017 | — | ✅ Sí, en cualquier momento tras 001-031 | Ninguno respecto a 032/034/035 |
| `034_commerce_events.sql` | 001, 010, 017 | `flow_run_events_event_type_check` | ✅ Sí, en cualquier momento tras 001-031 | Debe aplicarse **antes** de 035 si se quiere que sus 3 valores sobrevivan (035 ya los incluye igual, así que en la práctica el orden no rompe nada) |
| `035_flows_v3.sql` | 001, 010, 017, 031 | `flows_trigger_type_check`, `flow_runs_status_check`, `flow_run_events_event_type_check` | ✅ Sí, incluso si 032-034 nunca se aplican | Debe ser la **última** de las cuatro en aplicarse, si las cuatro se aplican, para que ninguna sobrescriba sus valores del constraint compartido |

**Orden recomendado**: `032 → 033 → 034 → 035` (orden numérico/alfabético — es además el orden que aplicaría
automáticamente `supabase db push`/el runner de migraciones de Supabase por defecto, sin intervención manual).

**Riesgo residual documentado** (no corregido en este ciclo, solo señalado): si en el futuro `034` se
reejecutara o modificara DESPUÉS de que `035` ya aplicó su versión del constraint, `034` volvería a pisar los
8 valores v3 (porque 034 no los conoce). Esto no ocurre bajo el comportamiento normal de un migration runner
(cada migración se aplica una sola vez, en orden, nunca se reaplica), pero es una fragilidad de diseño —dos
migraciones distintas siendo dueñas del mismo constraint— que vale la pena resolver a futuro (por ejemplo,
consolidando el CHECK en una sola migración de "fuente de verdad" una vez que 032-034 se comiteen).

## 6. Conclusión y recomendación final por migración

| Migración | ¿Huérfana? | ¿Conservar? | ¿Parte de esta rama (flows-v3)? |
|---|---|---|---|
| 032 | No — usada por `media-assets/route.ts` | Sí | No — es Flujos v1 |
| 033 | No — usada por `engine.ts` + `cron/route.ts` | Sí | No — es Flujos v1 |
| 034 | No — usada por `engine.ts` + `webhook/route.ts` (vía `commerce/sales.ts`) | Sí | No — es Flujos v1 (sus 3 valores de evento ya están fusionados dentro de 035) |
| 035 | N/A — es el trabajo de esta rama | Sí | **Sí — incluida en el commit de F0** |

**Hallazgo más importante de esta revisión**: mi auditoría previa (`untracked-api-audit.md`) calificó 033/034
como "huérfanas" basándose solo en buscar los NOMBRES de tabla en `src/`. Una búsqueda de los VALORES de
`event_type` reveló que están completamente wireadas en `engine.ts`, `cron/route.ts` y `webhook/route.ts`
(los tres ya modificados, sin comitear). Esto no cambia la recomendación de excluirlas de esta rama, pero sí
eleva su prioridad: es una funcionalidad v1 sustancial, terminada, y bloqueada únicamente por 3 migraciones
sin aplicar — vale la pena revisarla y comitearla pronto, por separado, antes de que el árbol de trabajo
crezca más.
