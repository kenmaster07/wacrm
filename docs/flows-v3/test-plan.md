# Flujos v3 — Plan de pruebas y criterios de aceptación

> Qué debe verificarse en cada fase y para cada nodo. Regla transversal: en TODA fase, antes del commit,
> `npm run typecheck && npm run lint && npm run test && npm run build` deben pasar limpios, y el CRM
> (Inbox, Contactos, Webhooks, Automatizaciones, Campañas) debe seguir operativo.

## 1. Niveles de prueba
- **Unitarias (vitest, co-localizadas `*.test.ts`)**: funciones puras del motor y ejecutores de nodo
  (validación, ruteo por puerto, interpolación de variables, compilación draft→versión, cancelación de jobs,
  guardas SSRF, split ponderado). Sin mocks de Supabase/Meta donde sea posible (patrón del motor actual).
- **Integración (servidor)**: rutas API con cliente admin + fixtures en una base de prueba (publish crea
  versión; simulate; cron drena jobs; import/export round-trip).
- **End-to-end (WhatsApp real)**: por el túnel (ver módulo WhatsApp config del CRM), enviar mensajes reales y
  observar el run en `flow_runs`/`flow_run_events` y los mensajes en el Inbox.

## 2. Criterios de aceptación por capacidad
- **Editor**: crear/mover/conectar (por puertos)/configurar/duplicar/eliminar nodos; multiselect; copy/paste;
  undo/redo; menú contextual; autosave con debounce; guardado manual; validación antes de publicar;
  restauración de viewport; prevención de conexiones inválidas (puerto→puerto incompatible); minimap y controles.
- **Versionado**: `publish` crea una `flow_versions` INMUTABLE y setea `published_version_id`; editar el flujo
  después NO altera runs en vuelo (un run creado antes de republicar sigue avanzando por su `flow_version_id`).
- **Scheduler**: Espera y Remarketing usan `flow_jobs` + `GET /api/flows-v3/cron` (NUNCA setTimeout de
  frontend ni procesos en memoria). Un job vencido reanuda el run; un job cancelado no se ejecuta.
- **Idempotencia**: reenvío del mismo `meta_message_id` no avanza dos veces el run.
- **Multi-tenancy (RLS)**: un usuario de la cuenta A no lee/edita/duplica/ejecuta ni ve `flow_jobs`/versiones/
  analítica de un flujo de la cuenta B.
- **Seguridad**: nodo HTTP rechaza URLs a IP privada/loopback/link-local (SSRF); secretos e imágenes de pago se
  procesan SOLO en servidor; simulador rate-limited.

## 3. Criterios por nodo
| Nodo | Debe verificarse |
|---|---|
| Inicio | único por flujo; el trigger crea el run apuntando a su `next` |
| Contenido | secuencia ordenada de bloques (texto/imagen/video/audio/archivo/contacto/retraso) se envía en orden con delays; variantes rotativas A/B/C alternan; variables `{{nombre}}` interpolan |
| Menú | cada opción = puerto estable (`option_id`, no índice); reordenar opciones no rompe edges; salida `no_reply` |
| Espera | segundos/min/horas/días; modo tiempo fijo (continue) y esperar respuesta (replied/timeout) |
| Condición | comparadores texto/número/booleano/etiqueta/variable; salidas true/false; grupos AND/OR |
| Remarketing | etapas con delay; secuencia + variantes; centinela de pago opcional por etapa; cancela al pagar/responder/abandonar |
| Validación de Pago | análisis de imagen SOLO en servidor (`analyzePaymentProofImage`); importe+moneda; criterios monto/fecha/titular/teléfono; puertos approved/rejected/manual/timeout |
| Agente IA | proveedor/modelo server-side (nunca API key en el JSON público); system prompt; temp/tokens; contexto/memoria opcional; var de salida; multimedia |
| Agente de Ventas | objetivo/catálogo/persistencia; puertos converted/continue/handover |
| Consulta RAG | recupera del `ai_knowledge` de la cuenta; inyecta contexto |
| Pase a Humano | mensaje de despedida; pausa el bot (conversación a pending); terminal |
| Asignar Variable | guarda `{{last_input}}`/valor en `flow_runs.vars` |
| Etiqueta | agrega/quita tag del contacto (`contact_tags`) |
| Actualizar Contacto | escribe campos name/email/company |
| Notificación interna | envía a número fijo; no visible al cliente |
| HTTP | método/URL/headers/body/timeout; guarda respuesta en var; puertos success/fail; guardas SSRF |
| Entrega de producto | crea/actualiza deal (`upsertCommerceDeal`) |
| Finalizar | termina el run (status completed) |

## 4. Puertas por fase
- **F0**: migración 035 aplica idempotente; `/flows-v3` carga tras el flag; build/typecheck/lint verdes;
  ninguna ruta/tabla vieja alterada.
- **F1**: crear→configurar→conectar→validar→publicar→simular un flujo de 4 nodos; ejecutarlo por WhatsApp real;
  republicar no afecta un run en vuelo.
- **F2**: Espera reanuda por cron; HTTP con SSRF; condición ramifica; variables persisten.
- **F3**: Agente IA responde con la BYOK de la cuenta (+ Groq); RAG recupera; handoff pausa el bot.
- **F4**: Pago valida imagen en servidor y rutea; Remarketing agenda y cancela; entrega crea deal.
- **F5**: carpetas/plantillas/import-export/compartir/KPIs; automatizaciones y keywords migradas y funcionando
  como flujos; analítica de embudo por nodo.
- **F6 (cutover)**: datos de producción migrados (conteos e integridad OK); navegación cambiada; módulo viejo
  retirado tras respaldo; sin runs viejos activos huérfanos.

## 5. Regresión
La suite vitest existente (incluyendo `src/lib/flows/*.test.ts` del motor viejo) debe seguir verde en cada
fase mientras el módulo viejo exista. Prueba manual mínima por fase: enviar un mensaje real y confirmar que
Inbox, auto-reply de IA y automatizaciones siguen funcionando.
