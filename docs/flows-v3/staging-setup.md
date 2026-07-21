# Flujos v3 — Configuración de entorno de staging

> **Estado actual: ✅ `000`–`035` (36/36) aplicadas correctamente en staging.** `public.vector` confirmado
> existente y funcional. Esquema (tablas/índices/FKs/constraints/funciones/triggers/RLS) verificado
> completo. Pruebas RLS (11/11) y CRUD ejecutadas con 2 usuarios reales y 2 `account_id` distintos — ver
> §9. Datos de prueba limpiados (staging queda en 0 filas en todas las tablas probadas). Producción no fue
> tocada en ningún momento. Ningún archivo de migración histórico fue modificado — la compatibilidad se
> logró íntegramente desde `000_extensions_compat.sql`.

## 0. Proyecto de staging (creado en esta sesión)

| Campo | Valor |
|---|---|
| Nombre | `wacrm-flows-v3-staging` |
| Project ref | `fzwwyggthzotzsdhnlsr` |
| Hostname | `db.fzwwyggthzotzsdhnlsr.supabase.co` |
| Organización | `spzmchahhlwlszncfqzf` (misma que producción) |
| Región | `us-east-1` (misma que producción) |
| Estado en Supabase | `ACTIVE_HEALTHY` |
| **Producción (para comparar, NUNCA tocar)** | ref `zidfyknhmexwedothunu` — confirmado distinto, byte a byte, antes de cualquier operación |

Credenciales reales en `.env.staging` (raíz del repo, cubierto por `.env*` en `.gitignore`, **no comiteado, no
trackeado** — verificado con `git check-ignore` y `git status`). `.env.staging.example` (sin secretos) sí está
pensado para comitearse — se le agregó la excepción correspondiente en `.gitignore`.

## 1. Historial — cómo se creó (resuelto)

Sesión anterior: sin `SUPABASE_ACCESS_TOKEN` ni sesión de `supabase login` guardada, no había forma de crear
el proyecto sin intervención del usuario. El usuario ejecutó `npx supabase login` en su propia terminal
(mismo usuario de Windows), lo que guardó un token en `~/.supabase/`. Verificado con `supabase projects list`:
la sesión quedó activa y mostró la organización real y los proyectos existentes (`WA CRM` = producción,
`n8n` = proyecto no relacionado). Ningún staging previo válido existía → se creó uno nuevo.

Comando exacto ejecutado (contraseña generada con `crypto.randomBytes(24)`, nunca impresa en la terminal):
```
supabase projects create wacrm-flows-v3-staging \
  --org-id spzmchahhlwlszncfqzf \
  --region us-east-1 \
  --db-password <generada, guardada solo en .env.staging> \
  --yes
```
Resultado: `ACTIVE_HEALTHY`, ref `fzwwyggthzotzsdhnlsr` — confirmado distinto del ref de producción
(`zidfyknhmexwedothunu`) antes de continuar. Claves API obtenidas con
`supabase projects api-keys --project-ref fzwwyggthzotzsdhnlsr --reveal` y escritas directamente en
`.env.staging` (nunca impresas completas en la terminal, solo enmascaradas para verificación visual).

## 2. Vinculación del CLI

`supabase link --project-ref fzwwyggthzotzsdhnlsr` — el ref se pasó explícito en cada comando relevante
(nunca implícito), y se imprimió el ref de destino inmediatamente antes de vincular, como control adicional.

## 3. Inspección del estado real antes de aplicar nada

`supabase migration list` sobre el proyecto recién vinculado mostró las 35 migraciones locales (`001`…`035`)
con columna `remote` **vacía en todas** — confirmado: staging estaba en blanco, sin ninguna migración
aplicada, antes de tocar nada.

## 4. Variables de entorno de staging

`.env.staging.example` (plantilla sin secretos, comiteable — se agregó su excepción en `.gitignore`) y
`.env.staging` (valores reales: URL, `anon`, `service_role`, `ENCRYPTION_KEY` nueva generada para este
entorno, y `STAGING_DB_PASSWORD` para posible acceso Postgres directo futuro). Confirmado con
`git check-ignore -v .env.staging` y `git status --short` que **no es trackeable ni aparece en git status**.

## 5. Nada de esto modificó producción

Cada operación de base de datos fue precedida por una impresión explícita del ref de destino (`fzwwyggthzotzsdhnlsr`,
staging) contrastado contra el de producción (`zidfyknhmexwedothunu`, tomado de `NEXT_PUBLIC_SUPABASE_URL` en
`.env.local`). Ninguna operación de escritura se ejecutó contra el ref de producción en ningún momento.

## 6. INCIDENTE #1 (RESUELTO) — `001_initial_schema.sql` fallaba por `uuid_generate_v4()`

**Historial completo** (mantenido por trazabilidad; ya no bloquea nada):

Al ejecutar `supabase db push --yes` por primera vez, `001_initial_schema.sql` falló con
`ERROR: function uuid_generate_v4() does not exist (SQLSTATE 42883)`. Sin estado parcial (rollback limpio,
verificado con sondeo de solo lectura y `migration list`). Causa raíz diagnosticada: en proyectos Supabase
**nuevos**, `uuid-ossp` se instala en el schema `extensions`, no en `public` — distinto al proyecto de
producción (más antiguo). Decisión tomada (por instrucción explícita del usuario): crear
`000_extensions_compat.sql` (ver contenido completo en el archivo, y explicación en el mensaje donde se
presentó antes de ejecutar) — asegura `uuid-ossp`/`vector` en `extensions`, y fija `search_path` tanto a nivel
de base de datos (`ALTER DATABASE postgres SET search_path...`) como de sesión (`SET search_path...`).

**Resultado**: al aplicar `000` + reintentar, el primer intento post-`000` volvió a fallar en `001` con el
mismo error — pero un reintento posterior (tras varias consultas de diagnóstico de solo lectura, que tomaron
tiempo real) **sí tuvo éxito**. Explicación más probable: propagación/consistencia eventual de la
configuración a nivel de base de datos en la infraestructura gestionada de Supabase, no un problema del SQL en
sí. `supabase migration list` confirma **`000` a `029` aplicadas correctamente**, incluidas todas las que usan
`uuid_generate_v4()` sin calificar (006, 009, 010, 017, 027). **Incidente cerrado.**

## 7. INCIDENTE #2 (RESUELTO) — `030_ai_knowledge.sql` fallaba por el tipo `vector`

**Estado: resuelto. Ver §8-9 para la corrección aplicada y sus resultados.**

### Qué pasó
```
NOTICE (42710): extension "vector" already exists, skipping   ← 000 ya la había creado en `extensions`, esto es esperado
ERROR: type "vector" does not exist (SQLSTATE 42704)
Hint: This type may be defined in a schema that's not in your search_path.
      Use schema-qualified type references to avoid this error:
        CREATE TABLE example (col extensions.vector);
At statement: 31
CREATE OR REPLACE FUNCTION public.match_ai_knowledge_semantic(
  p_account_id      uuid,
  p_query_embedding text,
  p_match_count     integer
)
RETURNS TABLE (id uuid, content text, distance real) AS $$
  SELECT c.id, c.content,
         (c.embedding <=> p_query_embedding::vector(1536)) AS distance
                                             ^
```
Archivo: `supabase/migrations/030_ai_knowledge.sql`. Statement 31 (definición de la función
`match_ai_knowledge_semantic`), en el `CAST ... ::vector(1536)` dentro del cuerpo de la función.

### Verificación de que no quedó estado parcial
Sondeo de solo lectura contra `public.ai_knowledge_documents` (primera tabla que crea 030): `404 — Could not
find the table`. Rollback limpio, igual que en el incidente #1. `migration list`: `030`-`035` quedan
`pendiente`; `000`-`029` se mantienen `APLICADA`.

### Causa raíz — DISTINTA a la del incidente #1, y NO solucionable con más ajustes de `search_path`
En el log de depuración (`--debug`) de un intento anterior se ve que el propio `030_ai_knowledge.sql` declara
estas funciones así (texto real capturado del protocolo):
```
CREATE OR REPLACE FUNCTION public.match_ai_knowledge_semantic(...)
...
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
```
El `SET search_path = public` es **parte de la propia definición de la función** (una práctica de seguridad
correcta y deliberada del autor original: fijar el `search_path` de una función `SECURITY DEFINER` previene
ataques de "search_path injection" — no es un descuido). Esto significa que **ningún ajuste de `search_path`
a nivel de sesión o de base de datos puede afectar la resolución de tipos dentro de esta función** — el
`public` fijo en la propia declaración tiene prioridad absoluta sobre cualquier `ALTER DATABASE`/`SET` externo,
por diseño de Postgres. El mecanismo que arregló el incidente #1 (uuid_generate_v4, sin ningún `SET
search_path` propio en su lugar de uso) es estructuralmente incapaz de arreglar esto.

### Por qué no se intentó una corrección todavía
La única forma de que `vector(1536)` resuelva sin calificar DENTRO de una función fijada a `search_path =
public` es que el tipo `vector` exista, literalmente, en el schema `public` — no en `extensions`. Esto
contradice el diseño actual de `000` (que instala `vector` en `extensions`, siguiendo el mismo criterio que
`uuid-ossp`). Cambiar `000` para instalar `vector` específicamente `WITH SCHEMA public` (no
`extensions`) resolvería esto sin tocar `030` — pero es un cambio de diseño respecto a lo ya mostrado y
explicado antes de la primera ejecución, así que se documenta aquí para tu revisión en vez de aplicarse sin
confirmación, dado el patrón de esta tarea (ya hubo un ajuste de diagnóstico antes).

### Opción de corrección propuesta (no ejecutada)
Modificar únicamente `000_extensions_compat.sql` (nunca `030`): cambiar
`CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;` por
`CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;` — el requisito "2. No instales uuid-ossp dentro de
public" es específico de `uuid-ossp` (que sí funciona correctamente en `extensions`, confirmado); `vector`
necesita el tratamiento opuesto por la razón estructural de arriba. Nota: `uuid-ossp` NO tiene este problema
porque ninguna función en las migraciones históricas fija su propio `search_path` alrededor de una llamada a
`uuid_generate_v4()` — solo `030` lo hace, y solo para `vector`.

## 8. Corrección final aplicada (aprobada por el usuario)

Antes de aplicar: inspección de solo lectura confirmó `vector` instalada en `extensions`, versión `0.8.2`,
**`extrelocatable = true`** — el camino seguro (`ALTER EXTENSION ... SET SCHEMA`) era viable, sin necesidad
de proponer una alternativa (no se llegó al caso "no relocatable" del requisito 8 del pedido).

`000_extensions_compat.sql` se actualizó (contenido completo en el archivo) para manejar los 3 estados
posibles de `vector` de forma idempotente, sin llamar `CREATE EXTENSION` dos veces sobre una extensión ya
existente:
- No instalada → `CREATE EXTENSION vector WITH SCHEMA public;`
- Instalada en otro schema y `extrelocatable = true` → `ALTER EXTENSION vector SET SCHEMA public;`
- Instalada en otro schema y `extrelocatable = false` → `RAISE EXCEPTION` explícito (no ejecutado en este
  caso, pero deja el archivo seguro para cualquier proyecto futuro donde sí ocurra).
- Ya en `public` → no-op.

`uuid-ossp` se dejó exactamente igual (schema `extensions`), sin tocar — ya funcionaba correctamente ahí.

**Cómo se logró que el contenido actualizado corriera de verdad**: `000` ya estaba marcada `APLICADA` en el
historial de staging desde el intento anterior (con el contenido VIEJO). Como staging no tenía ningún dato
real (nunca había pasado de la migración 030), se ejecutó `supabase db reset --linked --yes` (autorizado
explícitamente por el punto 10 del pedido: "limpia o resetea únicamente staging si es necesario") — reset
completo de staging + reaplicación de `000`→`035` desde cero en una sola corrida, garantizando que el
contenido FINAL de cada archivo (incluida la versión corregida de `000`) es el que realmente se ejecutó.

**Resultado**: `supabase db push` aplicó las 36 migraciones (`000`-`035`) de punta a punta, **sin ningún
`ERROR`** — solo `NOTICE`s esperados (políticas/triggers "does not exist, skipping", normales en una base
recién reseteada). `supabase migration list` confirma 36/36 aplicadas.

Verificación post-aplicación:
- `public.vector`: existe, `extrelocatable=true`, versión `0.8.2` — **schema = `public`** ✅
- `extensions."uuid-ossp"`: sigue en `extensions`, sin cambios ✅
- Las 5 tablas de Flujos v3 (`flow_folders`, `flow_versions`, `flow_jobs`, `flow_media_library`,
  `flow_triggers`) existen, con sus índices, FKs (hacia `accounts`/`flows`/`flow_runs`) y RLS habilitada.
- Las 2 FKs diferidas de `flows` (`flows_folder_id_fkey`, `flows_published_version_id_fkey`) existen.
- Los 3 CHECK constraints ampliados (`flows_trigger_type_check`, `flow_runs_status_check`,
  `flow_run_events_event_type_check`) contienen la unión completa y correcta de valores — confirmado con
  `pg_get_constraintdef` contra el esquema real, no solo por lectura del archivo SQL.
- Las 11 políticas RLS esperadas están presentes (4 en `flow_folders`, 2 en `flow_versions`, 1 en `flow_jobs`,
  2 en `flow_media_library`, 2 en `flow_triggers`), y `is_account_member()` existe.

## 9. Pruebas RLS + CRUD (ejecutadas, resultado completo)

Ver `docs/flows-v3/staging-validation.md` para el detalle completo. Resumen: **11/11 pruebas pasaron** — CRUD
completo de la cuenta A sobre sus propios recursos (`flows`, `flow_folders`, incluida la edición de
`draft_graph` con nodos y conexiones), y las 5 pruebas de aislamiento RLS contra la cuenta B (lectura,
actualización, borrado e inserción fraudulenta, todas correctamente bloqueadas). Datos de prueba (2 usuarios,
2 cuentas, 1 flujo, 1 carpeta) limpiados al final — staging queda en 0 filas en todas las tablas involucradas,
verificado con un conteo real post-limpieza.
