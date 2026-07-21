# Migración 035_flows_v3.sql — Revisión de correctitud

> **Actualización — ✅ ya se ejecutó de forma aplicada real, con éxito completo (36/36 migraciones).** Contra
> el proyecto de staging `wacrm-flows-v3-staging` (ref `fzwwyggthzotzsdhnlsr`). Ver `docs/flows-v3/staging-setup.md`
> §8-9 para el procedimiento completo, la corrección final de `000_extensions_compat.sql`, y los resultados
> de verificación de esquema + RLS + CRUD. Los dos incidentes encontrados en el camino (`001` por
> `uuid_generate_v4()`, `030` por el tipo `vector`) están **ambos resueltos** — ninguno estaba en `035`
> misma, ambos eran de migraciones anteriores en la cadena, y ninguno requirió modificar ningún archivo de
> migración histórico. El aviso original de abajo (sin Docker/psql) describe el estado ANTES de crear el
> staging; se conserva por trazabilidad de la revisión estática que sí se hizo primero.
>
> **Hallazgo nuevo relevante para cualquier migración futura con `SECURITY DEFINER`**: `030_ai_knowledge.sql`
> declara sus funciones RPC (`match_ai_knowledge_fts`, `match_ai_knowledge_semantic`) con
> `SET search_path = public` en la propia definición de la función — práctica de seguridad correcta para
> `SECURITY DEFINER` (previene search_path injection). Efecto colateral: esto hace que **ningún ajuste de
> `search_path` externo (sesión, rol, ni `ALTER DATABASE`) pueda afectar la resolución de tipos/funciones
> DENTRO del cuerpo de esas funciones** — solo `public` es visible ahí, siempre. Cualquier migración nueva
> (incluida `035` y las de fases futuras de Flujos v3) que declare una función `SECURITY DEFINER` y necesite
> un tipo/función de una extensión debe, o bien fijar su propio `search_path` para incluir `extensions`
> explícitamente, o bien calificar la referencia (`extensions.nombre`) dentro del cuerpo — un `ALTER DATABASE`
> genérico como el de `000_extensions_compat.sql` NO alcanza a cubrir este caso. `035_flows_v3.sql` no declara
> ninguna función `SECURITY DEFINER` propia, así que no le afecta — se deja anotado para cuando se agreguen
> funciones RPC del motor v3 en fases posteriores.

> **Aviso de alcance original** (contexto histórico — ya superado, ver arriba): este entorno de desarrollo NO
> tenía Docker ni un cliente Postgres local (`psql`), y no había un proyecto Supabase de staging configurado.
> Por lo tanto no fue posible ejecutar la migración de forma aplicada dentro de esa sesión. Lo que sigue
> (secciones originales, sin cambios) fue una revisión ESTÁTICA (trazado manual, línea por línea, contra el
> schema real verificado en las migraciones `001`–`034` y contra `is_account_member()`), hecha antes de que
> el staging existiera.

## 1. Verificación de referencias (todo objeto referenciado existe)
| Referencia en 035 | Existe desde | Verificado |
|---|---|---|
| `uuid_generate_v4()` | extensión `uuid-ossp`, migración 001 | ✅ |
| `accounts(id)` | 017 | ✅ |
| `whatsapp_config(id)` | 001 (PK `id`) | ✅ |
| `flows`, `flow_runs`, `flow_run_events` | 010, extendidas por 012/016/017 | ✅ |
| `is_account_member(target_account_id, min_role DEFAULT 'viewer')` | 017, `SECURITY DEFINER` | ✅ firma exacta confirmada |
| función `update_updated_at_column()` | 001 | no se usa en 035 (no hay `updated_at` en las tablas nuevas salvo vía trigger existente en `flows`) |
| publicación `supabase_realtime` | ya existe (010 la crea implícitamente vía Supabase) | ✅ patrón idéntico al usado en 010 para `flow_runs` |

## 2. Verificación de nombres de constraint auto-generados
Postgres nombra un CHECK inline como `<tabla>_<columna>_check` salvo que se nombre explícitamente. 035 hace
`DROP CONSTRAINT IF EXISTS` + `ADD CONSTRAINT` con esos nombres exactos:
- `flows_trigger_type_check` — el CHECK original en 010 es inline sobre la columna `trigger_type` sin nombre
  explícito → nombre auto-generado coincide. Además, **el mismo patrón** (DROP+CREATE con ese nombre exacto)
  ya lo usó `016_flow_media.sql` para `flow_nodes_node_type_check`, confirmando que la convención de nombres
  auto-generados de este proyecto es estable entre migraciones.
- `flow_runs_status_check` — mismo razonamiento, columna `status` inline en 010.
- `flow_run_events_event_type_check` — mismo razonamiento, columna `event_type` inline en 010. **Este es el
  que también toca `034_commerce_events.sql`** — ver §4 (conflicto resuelto).

**Riesgo residual**: si en algún momento CUALQUIER migración le puso un nombre EXPLÍCITO distinto a alguno de
estos CHECKs (no encontrado en la revisión de 001–034), el `DROP CONSTRAINT IF EXISTS` con el nombre
auto-generado sería un no-op silencioso y el `ADD CONSTRAINT` fallaría por nombre duplicado. Mitigación antes
de aplicar: correr `\d flows` / `\d flow_runs` / `\d flow_run_events` (o el equivalente `information_schema`)
en el entorno real y confirmar los nombres antes de ejecutar 035.

## 3. Orden de creación (sin referencias hacia adelante)
- `flows.folder_id` se añade como columna simple (sin FK) en el bloque 1; la FK hacia `flow_folders(id)` se
  agrega en un bloque `DO $$ ... $$` DESPUÉS de que `flow_folders` se crea (bloque 2) — correcto.
- `flows.published_version_id` se añade DESPUÉS de que `flow_versions` existe (bloque 3), con la misma técnica
  `DO $$ ... $$` condicional sobre `information_schema.table_constraints` para no duplicar la FK en reejecuciones.
- `flow_jobs`, `flow_media_library`, `flow_triggers` solo referencian tablas ya existentes al momento de su
  creación (`flow_runs`, `accounts`, `flows`). Sin dependencias circulares.

## 4. Conflicto detectado y resuelto: `flow_run_events_event_type_check`
`034_commerce_events.sql` (preexistente, sin comitear, ver `untracked-api-audit.md`) TAMBIÉN hace
`DROP CONSTRAINT IF EXISTS flow_run_events_event_type_check` + `ADD CONSTRAINT` con un conjunto de valores
DISTINTO (agrega `follow_up_sent`, `follow_up_failed`, `sale_detected` en vez de los valores v3). Si ambas
migraciones se aplican en orden numérico (032→033→034→035), la de 035 corre última — por eso 035 **incluye
explícitamente los 3 valores de 034** en su propio CHECK, para que el resultado final tenga la unión completa
sin importar si 032-034 se aplican antes o no (si no se aplican, esos 3 valores simplemente quedan inertes en
el CHECK, sin efecto).

## 5. Idempotencia
Cada `CREATE TABLE` usa `IF NOT EXISTS`; cada `ADD COLUMN` usa `IF NOT EXISTS`; cada `CREATE INDEX` usa
`IF NOT EXISTS`; cada `CREATE POLICY` va precedida de `DROP POLICY IF EXISTS`; los bloques `DO $$` de FK
condicionan sobre `information_schema.table_constraints`. Re-ejecutar 035 dos veces seguidas debe ser un no-op
la segunda vez — **no verificado de forma aplicada** (ver aviso de alcance arriba).

## 6. RLS — trazado manual (pendiente de prueba aplicada con 2 account_id reales)
Todas las tablas nuevas siguen el patrón exacto de 017: `is_account_member(account_id)` para SELECT,
`is_account_member(account_id, 'agent')` para escritura. Sin políticas de cliente en `flow_jobs` más que
SELECT (las escrituras son `service_role`, igual que `automation_pending_executions`). `flow_versions` es
INSERT+SELECT solamente (inmutable, sin UPDATE/DELETE por diseño).

**Prueba pendiente (requiere entorno real, no se puede simular sin DB)**: crear 2 cuentas de prueba
(`account_id` A y B), 1 flujo v3 en cada una, y confirmar con un JWT de cada cuenta que:
1. Un usuario de A ve solo sus `flow_folders`/`flows`/`flow_versions`/`flow_jobs`/`flow_media_library`/`flow_triggers`.
2. Un usuario de A no puede INSERT/UPDATE en filas de B (debe fallar por RLS, no por 404).
3. Un usuario con rol `viewer` en A puede leer pero no puede publicar/crear (falla el `is_account_member(..., 'agent')`).

## 7. Conclusión
No se encontraron errores de sintaxis, referencias rotas, ni dependencias circulares en la revisión estática.
El único hallazgo real fue el conflicto de constraint con `034_commerce_events.sql`, ya resuelto en el archivo.
**Esto no reemplaza una prueba aplicada.** No aplicar en ningún entorno compartido sin antes: (a) confirmar los
nombres de constraint reales (§2), y (b) correr la prueba de RLS con 2 cuentas (§6).
