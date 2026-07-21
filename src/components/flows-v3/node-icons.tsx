/**
 * Mapa de iconos (lucide) por tipo de nodo v3. Separado de `node-catalog.ts`
 * (que es puro, sin React) para mantener ese módulo testeable sin UI.
 *
 * Se expone como un RECORD (no una función) para que los consumidores usen
 * acceso a propiedad (`NODE_ICON[type]`) — el patrón que la regla
 * `react-hooks/static-components` acepta; una llamada de función que devuelve
 * un componente se marca como "componente creado durante el render".
 */
import {
  Clock,
  Flag,
  GitFork,
  ListChecks,
  MessageCircle,
  PlayCircle,
  Workflow,
} from 'lucide-react';

import type { FlowV3NodeType } from '@/lib/flows-v3/types';

export const NODE_ICON: Record<FlowV3NodeType, typeof Workflow> = {
  inicio: PlayCircle,
  contenido: MessageCircle,
  menu: ListChecks,
  espera: Clock,
  condicion: GitFork,
  finalizar: Flag,
  // Tipos de fases posteriores — icono genérico por ahora.
  set_variable: Workflow,
  etiqueta: Workflow,
  actualizar_contacto: Workflow,
  notificacion: Workflow,
  http: Workflow,
  agente_ia: Workflow,
  agente_ventas: Workflow,
  consulta_rag: Workflow,
  pase_humano: Workflow,
  validacion_pago: Workflow,
  remarketing: Workflow,
  entrega: Workflow,
  google_sheets: Workflow,
};
