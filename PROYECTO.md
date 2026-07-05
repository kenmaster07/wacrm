# PROYECTO — Bitácora y plan (wacrm personalizado)

> Documento maestro del proyecto. Resume qué se hizo, cómo se corre, la
> arquitectura, y el plan de WhatsApp (YCloud + coexistencia).
> Pensado para versionarse en GitHub y no perder el avance.

**Producto:** CRM para WhatsApp (Next.js 16 + Supabase).
**Objetivo de negocio:** venderlo como **suscripción mensual** para
**inmobiliarias** y **consultorios médicos/dentales**, con cobros vía
**Hotmart**.

Última actualización: **2026-07-04**

---

## 1. Estado actual (hecho)

- [x] Dependencias instaladas (`npm install` dentro de `wacrm/`).
- [x] Supabase verificado (proyecto `zidfyknhmexwedothunu`).
- [x] Base de datos creada — 30 migraciones (`001`→`030`) aplicadas con
      `supabase db push`.
- [x] Servidor de desarrollo funcionando en http://localhost:3000.
- [x] Antivirus duplicado (ESET) desinstalado; Windows Defender activo.
- [x] Limpieza de disco (instaladores/duplicados) — liberados ~3 GB.
- [x] Botón `Iniciar CRM.bat` en el Escritorio para arrancar el server.
- [x] **Migración 031** — columnas `provider` / `ycloud_from` /
      `webhook_secret` en `whatsapp_config` (aplicada).
- [x] **YCloud + COEXISTENCIA FUNCIONANDO END-TO-END** (validado en vivo
      2026-07-04 con número real `+59178674750` vía túnel ngrok):
  - [x] Recibir mensajes de clientes → entran al CRM.
  - [x] Echoes (mensajes desde el teléfono) → se reflejan en el CRM.
  - [x] Responder desde el inbox del CRM → sale por YCloud (wamid real).
  - [x] Verificación de firma YCloud corregida: se firma `{t}.{body}`
        (la doc pública decía `{t}.{body}.` con punto de más — es falso).

## 1.b Copia de seguridad (versión inglés)

Antes de traducir el CRM al español se creó un respaldo del estado
**en inglés**: carpeta física aparte + etiqueta git `english-baseline`
(commit `fcee6a4`). El plan es traducir la copia de trabajo a español y
dejar el respaldo en inglés intacto.

## 2. Cómo correr en local

```powershell
cd C:\Users\LEGACY-PC\Desktop\SAS\APP\wacrm
npm run dev     # o doble clic en "Iniciar CRM.bat" del Escritorio
```
Esperar `✓ Ready`, luego abrir http://localhost:3000.
**No cerrar la ventana** mientras se usa (cierra el servidor).

> La PC tiene ~3.8 GB de RAM. Correr el server local es pesado; para
> desarrollo real conviene un VPS o Codespaces. Editar archivos sí es
> liviano.

## 3. Stack y estructura

- **App:** Next.js 16 (App Router), React 19, TypeScript, Tailwind v4.
- **Datos/Auth:** Supabase (Postgres + Auth + Storage + RLS).
- **WhatsApp (hoy):** Meta Cloud API directa. **(A migrar a YCloud, ver §5.)**
- **IA:** OpenAI/Anthropic, clave por cuenta cifrada (BYO-key).

Carpetas clave (`src/`):
- `app/(dashboard)/` — cada carpeta = una pestaña del panel.
- `app/api/whatsapp/` — webhook, envío, plantillas, config.
- `lib/whatsapp/` — capa de integración con Meta (**punto a adaptar a YCloud**).
- `lib/ai/` — agente de IA + base de conocimiento (RAG) + handoff.
- `lib/flows/` y `components/flows/` — constructor visual (React Flow).
- `lib/automations/` — automatizaciones no-code.
- `app/globals.css` — colores/tema (variables CSS).
- `supabase/migrations/` — esquema completo de la base de datos.

## 4. Personalización (se puede en cualquier momento)

La integración de WhatsApp/IA es **plomería de datos** (por debajo); la
apariencia y estructura es **otra capa** (por encima). Son independientes.
Conectar YCloud/IA **no bloquea** el diseño. Se puede siempre:
- Cambiar **colores/marca** → `src/app/globals.css`.
- Añadir **pestañas/páginas** → `src/app/(dashboard)/<nueva>`.
- Modificar **componentes** → `src/components/`.
- Ampliar el **constructor visual de flujos** (tipo ManyChat) con más
  nodos (enviar plantilla, esperar X días, condición, etiquetar, iniciar
  IA) para armar **campañas de seguimiento**.

## 5. Plan WhatsApp — YCloud + Coexistencia

**Coexistencia** = el número vive en la app WhatsApp Business del teléfono
**y** en la API a la vez; los mensajes se sincronizan (Messaging Echoes).

**Decisión:** usar **YCloud** como proveedor (BSP), **sin ser partner**
al inicio (cuenta normal de YCloud → API key + webhook). El auto-onboarding
con Embedded Signup de YCloud se añade después para escalar (Modelo B).

### Las 4 piezas a integrar (NO es solo el webhook)

1. **Envío (outbound)** — cambiar `src/lib/whatsapp/` para enviar a la
   **API de YCloud** en vez de `graph.facebook.com`.
2. **Webhook (inbound)** — `app/api/whatsapp/webhook` debe parsear el
   **formato y la firma de YCloud**.
3. **Credenciales por cliente** — guardar API key/canal de YCloud en
   `whatsapp_config` (la tabla ya es **por cuenta**).
4. **Echoes (coexistencia)** — los mensajes enviados **desde el teléfono**
   del cliente también deben entrar al CRM.

> Truco de arquitectura: centralizar **un** punto de "enviar" y **uno** de
> "recibir/normalizar" hacia YCloud. Hecho eso, la **IA, los flujos, las
> automatizaciones y las campañas** funcionan por encima sin cambios.
> El inbox/contactos/pipelines trabajan contra la base de datos, no contra
> Meta, así que **no se reescriben**.

### Multi-cliente (para vender)

- **Sin partner (ahora):** cada cliente conecta su número en YCloud y se
  pega su API key en su cuenta del CRM (alta manual). Un solo webhook en el
  VPS recibe todo; se identifica por número/canal y se guarda en la cuenta
  correcta.
- **Con partner (después):** botón "Conectar WhatsApp" con Embedded Signup
  de YCloud → el cliente se auto-engancha con un QR.

### Realidad local vs VPS (IMPORTANTE)

La coexistencia **no se prueba del todo en `localhost` puro**: Meta/YCloud
mandan los mensajes a un **webhook público HTTPS**, y no pueden llegar a tu
localhost. Opciones para probar:
- **Túnel (ngrok/cloudflared)** → expone tu localhost con HTTPS (dev).
- **VPS** (recomendado) → HTTPS real; se prueba la coexistencia ahí.

Se puede **construir y probar la lógica** de flujos/automatizaciones en
local; la **vuelta completa con WhatsApp real** requiere túnel o VPS.

### Datos técnicos de referencia (coexistencia)

- Webhooks de coexistencia: `history`, `smb_app_state_sync`,
  `smb_message_echoes` (además de `messages`).
- Requisitos: WhatsApp Business app v2.24.17+, número NO registrado ya en
  Cloud API, webhook HTTPS funcionando.
- Tope de velocidad número dual: ~5–20 mensajes/seg.

Fuentes:
- https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
- https://helpdocs.ycloud.com/help-center/whatsapp-accounts-management/create-a-whatsapp-api-account/whatsapp-business-app-coexistence

## 6. Despliegue (resumen)

- **Hosting:** VPS (Hetzner/DigitalOcean/Contabo) + **EasyPanel**.
- Subir `wacrm/` a **tu** GitHub → EasyPanel construye desde el repo.
- Variables de entorno en EasyPanel (no `.env` en el server).
- Dominio + SSL (Let's Encrypt) → HTTPS para el webhook.
- Cron para automatizaciones/flujos con esperas.

## 7. Roadmap / pendientes

- [x] **Integrar YCloud** — adaptador, dispatcher, webhook (entrantes +
      echoes), UI de config, y envío del inbox por YCloud. ✅ Validado en vivo.
- [ ] **Enchufar IA/flujos/automatizaciones al dispatcher YCloud.** El
      inbox ya envía por YCloud; falta que `engineSendText`/`engineSendMedia`
      (en `src/lib/flows/meta-send.ts` y `src/lib/automations/meta-send.ts`)
      también ramifiquen a YCloud — mismo patrón que se aplicó a
      `send-message.ts`. Necesario para que el bot de IA y los flujos
      respondan por YCloud. (Plantillas por YCloud tampoco están soportadas
      aún — hoy lanzan un error claro.)
- [ ] **Traducir el CRM a español** (la copia de trabajo; el respaldo
      inglés queda intacto — ver §1.b).
- [ ] **Seguridad:** rotar claves expuestas (Supabase, `ENCRYPTION_KEY`,
      `META_APP_SECRET`, `webhook_secret` de YCloud, contraseña de la BD).
- [ ] Crear primer usuario y explorar el panel.
- [ ] Personalizar marca (colores, logo) por rubro.
- [ ] Mejorar constructor visual de flujos (campañas de seguimiento).
- [ ] Configurar IA por rubro (persona + base de conocimiento).
- [ ] Desplegar en VPS + reemplazar la URL de ngrok por el dominio fijo.
- [ ] (Modelo B) Facturación Hotmart + planes/límites + Embedded Signup.

---

## Nota de negocio

- **Modelo A (primero):** una instancia por cliente; Hotmart cobra;
  provisión manual. Vender ya.
- **Modelo B (después):** SaaS multi-tenant con webhooks de Hotmart +
  planes. El CRM **no** trae facturación integrada; se construye.
