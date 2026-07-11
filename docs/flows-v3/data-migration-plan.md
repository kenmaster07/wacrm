# Flujos v3 — Plan de migración de datos

> Cómo mueven los datos de producción de Flujos (v1/v2) al modelo v3, sin pérdida y de forma reversible.
> Principio rector: **todo es aditivo hasta el cutover (F6)**. El esquema viejo (`flows`, `flow_nodes`,
> `flow_runs`, `flow_run_events`) permanece intacto y operativo durante toda la coexistencia.

## 1. Estrategia general
- **Fase de coexistencia (F0–F5)**: las tablas v3 conviven con las viejas. Ningún `DROP` ni `DELETE` de datos
  existentes. El motor decide, por flujo, si usa v3 o el motor viejo.
- **Cutover (F6)**: se migran los flujos restantes, se cambia la navegación principal, y solo entonces se
  ejecuta una migración de decomisión explícita (con respaldo previo). Nunca antes de pasar los criterios de
  aceptación (`test-plan.md`).

## 2. Datos existentes a migrar
- **Flujos** (`flows` + `flow_nodes`): hay al menos flujos reales en producción (p.ej. "Menú de bienvenida",
  estado draft, verificado en la cuenta actual). Cada flujo viejo → un `flows` v3 (misma fila extendida) con
  un `draft_graph` reconstruido; si estaba `active` → además una `flow_versions` publicada inicial.
- **Runs en vuelo** (`flow_runs` con `status='active'`): NO se migran. Siguen ejecutándose en el motor viejo
  (que permanece vivo en coexistencia) hasta completarse o expirar por el cron viejo. Runs nuevos → v3.
- **Automatizaciones + Palabras Clave** (`automations`, `automation_steps`, keywords): se migran a `flows` +
  `flow_triggers` en **F5** (absorción), no antes. Documentado en su propia sección de F5.

## 3. Script de conversión flujo→v3 (idempotente, reversible)
Para cada `flows` viejo:
1. Reconstruir el `draft_graph` (React Flow):
   - Nodos: uno por `flow_nodes`, con `id` = nuevo UUID pero conservando `node_key` viejo como campo estable
     interno; `type` mapeado (`send_message`→`content`, `send_buttons`/`send_list`→`menu`, etc.);
     `config` traducido al shape v3; `position` desde `position_x/y` o vía `dagre` si están en (0,0).
   - Edges: derivados con la lógica de `src/lib/flows/edges.ts` (`deriveCanvasEdges`) — cada `next_node_key`/
     `button.next_node_key`/`row.next_node_key`/`true_next`/`false_next` → un edge con `source_port` estable
     (para menú, el `option_id` = `reply_id` viejo).
2. Si `status='active'`: compilar el `draft_graph` a una `flow_versions` (version_number=1) y setear
   `published_version_id`. Si era `draft`/`archived`: solo `draft_graph`, sin versión.
3. Mapear `trigger_type`/`trigger_config` (los valores viejos keyword|first_inbound_message|manual son un
   subconjunto de los nuevos; `catch_all`/`ai_intent` son solo v3).
- **Idempotencia**: marcar los flujos ya migrados (p.ej. columna `migrated_from_legacy_id` o tabla de mapeo)
  para poder re-ejecutar el script sin duplicar.
- **Reversibilidad**: el script no borra ni altera las filas viejas; solo crea filas v3. Revertir = borrar las
  filas v3 creadas (identificables por el mapeo).

## 4. Mapeo de tipos de nodo v1 → v3
| v1 (`flow_nodes.node_type`) | v3 |
|---|---|
| start | inicio |
| send_message | contenido (un bloque de texto) |
| send_media | contenido (un bloque multimedia) |
| send_buttons | menú (puertos = reply_id de cada botón) |
| send_list | menú (puertos = reply_id de cada fila) |
| collect_input | contenido/espera con captura + set_variable (o un nodo dedicado si se decide) |
| condition | condición |
| set_tag | agregar/quitar etiqueta |
| handoff | pase a humano |
| end | finalizar |
| http_fetch (reservado, sin datos) | petición HTTP |

## 5. Respaldo
- Antes del cutover (F6): export JSON de todos los `flows` + `flow_nodes` de producción (vía el endpoint de
  export de v3 o un dump SQL), guardado fuera de la base. La migración de decomisión (drop de tablas viejas)
  se hace en un commit separado, posterior y explícito, nunca en la misma migración que crea v3.

## 6. Verificación de la migración
- Conteo: nº de `flows` v3 con `migrated_from_legacy_id` = nº de `flows` viejos.
- Integridad de grafo: para cada flujo migrado, todo edge apunta a un nodo existente; el nodo de entrada existe.
- Runs viejos: siguen avanzando/expirando con normalidad (probar con un run activo real por el túnel de WhatsApp).
- Ejecutar la suite vitest de migración (tests dedicados con fixtures de flujos v1 → grafos v3 esperados).
