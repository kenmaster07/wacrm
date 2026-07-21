# Flujos v3 — Validación en staging (RLS + CRUD)

> **Estado: ✅ EJECUTADA. 11/11 pruebas pasaron.** Contra el proyecto de staging `wacrm-flows-v3-staging`
> (ref `fzwwyggthzotzsdhnlsr`), con las 36 migraciones (`000`-`035`) aplicadas — ver `staging-setup.md` §8
> para cómo se llegó a ese estado. Las pruebas se ejecutaron directamente contra PostgREST (la API REST
> automática de Supabase sobre las tablas), usando JWT reales de 2 usuarios de prueba — no contra rutas de
> `/api/flows-v3/*` porque esas aún no existen (la implementación del editor sigue sin empezar, por
> instrucción explícita). Esto prueba el modelo de datos y las políticas RLS en sí, independientemente de
> la capa de aplicación.

## Configuración de la prueba

- 2 usuarios creados vía Supabase Auth Admin API (`/auth/v1/admin/users`), con contraseña generada
  aleatoriamente y nunca expuesta en la terminal ni guardada en el repositorio (archivo temporal local
  `.staging-test-users.json`, en `.gitignore`, borrado al finalizar).
- Cada usuario, al crearse, obtuvo automáticamente su propia `account` + `profile` con `account_role='owner'`
  (trigger `handle_new_user` de la migración 017) — confirmado con 2 `account_id` distintos:
  - Cuenta A: `6579a489-77c3-40bb-8002-3f9ea9bdd9df`
  - Cuenta B: `e765e786-434d-48a0-97dc-4e4257af17a1`
- Autenticación real (`POST /auth/v1/token?grant_type=password`) para obtener un JWT de cada usuario — las
  pruebas usan ese JWT, NO la `service_role` key, para que RLS se evalúe de verdad.

## Resultado — 11/11 PASS

| # | Prueba | Resultado | Detalle |
|---|---|---|---|
| 1 | A crea su flujo (`INSERT` en `flows`, `schema_version=3`) | ✅ PASS | `status=201` |
| 2 | A lee su flujo (`SELECT`) | ✅ PASS | 1 fila devuelta |
| 3 | A añade nodos y conexiones (`UPDATE draft_graph` con 2 nodos + 1 edge) | ✅ PASS | `draft_graph.nodes.length=2` tras el update |
| 4 | A crea una carpeta (`INSERT` en `flow_folders`, recurso propio) | ✅ PASS | `status=201` |
| 5 | B **NO** puede leer el flujo de A | ✅ PASS | `SELECT` devuelve 0 filas (RLS filtra silenciosamente, no error) |
| 6 | B **NO** puede modificar el flujo de A | ✅ PASS | `UPDATE` afecta 0 filas |
| 7 | B **NO** puede eliminar el flujo de A | ✅ PASS | `DELETE` afecta 0 filas |
| 8 | B **NO** puede insertar un flujo fraudulento en la cuenta de A | ✅ PASS | `status=403` (bloqueado por el `WITH CHECK` de la política INSERT) |
| 9 | El flujo de A sigue intacto después de los intentos de B | ✅ PASS | `name` sin cambios |
| 10 | A elimina su propio flujo (`DELETE`, recurso propio) | ✅ PASS | 1 fila eliminada |
| 11 | A elimina su propia carpeta (`DELETE`, recurso propio) | ✅ PASS | 1 fila eliminada |

Cubre exactamente lo pedido: cuenta A puede crear/leer/actualizar (incluyendo añadir nodos y conexiones al
`draft_graph`)/eliminar sus propios recursos; cuenta B no puede leer, modificar, eliminar, ni insertar nada
en los recursos/cuenta de A.

## Limpieza

Tras las pruebas: se eliminaron ambas `accounts` (cascada elimina el `profile` asociado, vía
`ON DELETE CASCADE` de la migración 017) y luego ambos usuarios de `auth.users` (en ese orden, porque
`accounts.owner_user_id` es `ON DELETE RESTRICT` — hay que borrar la cuenta antes que el usuario dueño).
Verificación final con conteo real: `accounts=0, profiles=0, flows=0, flow_folders=0, flow_versions=0` — staging
queda exactamente como estaba antes de la prueba, sin ningún dato de prueba residual. Los archivos locales
con credenciales de prueba (`.staging-test-users.json`, `.staging-test-results.json`) fueron borrados del
disco al finalizar.
