/**
 * Catálogo de nodos de Flujos v3 — capa PURA (sin React), testeable en
 * aislamiento.
 *
 * Contiene, por tipo de nodo: etiqueta, categoría, color (oklch), si acepta
 * entrada, si es terminal, sus PUERTOS DE SALIDA tipados (derivados del
 * config), y un resumen de una línea. Los iconos (componentes React) viven
 * aparte en `src/components/flows-v3/node-icons.tsx` para mantener este módulo
 * libre de dependencias de UI.
 *
 * FASE ACTUAL: solo 6 tipos son creables desde el editor (inicio, contenido,
 * menu, espera, condicion, finalizar). El resto del catálogo v3 se completa en
 * fases posteriores; aquí se incluyen colores/labels de esos tipos para que el
 * canvas nunca quede sin metadatos si un flujo migrado los contiene, pero NO se
 * exponen en la librería de "Añadir nodo".
 */

import type { FlowV3NodeType, FlowV3Port } from './types';

export interface CatalogNode {
  id: string;
  type: FlowV3NodeType;
  config: Record<string, unknown>;
}

// ============================================================
// Etiquetas y categorías
// ============================================================
export const NODE_LABEL: Record<FlowV3NodeType, string> = {
  inicio: 'Inicio',
  contenido: 'Contenido',
  menu: 'Menú',
  espera: 'Espera',
  finalizar: 'Finalizar',
  condicion: 'Condición',
  set_variable: 'Asignar variable',
  etiqueta: 'Etiqueta',
  actualizar_contacto: 'Actualizar contacto',
  notificacion: 'Notificación',
  http: 'Petición HTTP',
  agente_ia: 'Agente IA',
  agente_ventas: 'Agente de ventas',
  consulta_rag: 'Consulta RAG',
  pase_humano: 'Pase a humano',
  validacion_pago: 'Validación de pago',
  remarketing: 'Remarketing',
  entrega: 'Entrega de producto',
  google_sheets: 'Google Sheets',
};

export const NODE_BLURB: Partial<Record<FlowV3NodeType, string>> = {
  inicio: 'Punto de entrada del flujo',
  contenido: 'Envía un mensaje al cliente',
  menu: 'Ofrece opciones seleccionables',
  espera: 'Pausa el flujo un tiempo o espera respuesta',
  condicion: 'Se ramifica según una regla',
  finalizar: 'Termina el flujo',
};

/** Tipos creables desde la librería en ESTA fase, agrupados por categoría. */
export const LIBRARY_GROUPS: {
  category: 'basicos' | 'logica';
  label: string;
  types: FlowV3NodeType[];
}[] = [
  {
    category: 'basicos',
    label: 'Básicos',
    types: ['inicio', 'contenido', 'menu', 'finalizar'],
  },
  {
    category: 'logica',
    label: 'Lógica',
    types: ['espera', 'condicion'],
  },
];

// ============================================================
// Colores (oklch) por tipo — mismo enfoque que el editor v1
// ============================================================
const NODE_HUE: Record<FlowV3NodeType, { l: number; c: number; h: number }> = {
  inicio: { l: 0.62, c: 0.13, h: 162 },
  contenido: { l: 0.6, c: 0.18, h: 293 },
  menu: { l: 0.62, c: 0.16, h: 254 },
  espera: { l: 0.72, c: 0.15, h: 65 },
  finalizar: { l: 0.55, c: 0.01, h: 260 },
  condicion: { l: 0.6, c: 0.18, h: 330 },
  set_variable: { l: 0.65, c: 0.13, h: 40 },
  etiqueta: { l: 0.65, c: 0.15, h: 350 },
  actualizar_contacto: { l: 0.65, c: 0.1, h: 200 },
  notificacion: { l: 0.7, c: 0.15, h: 90 },
  http: { l: 0.62, c: 0.15, h: 220 },
  agente_ia: { l: 0.6, c: 0.2, h: 300 },
  agente_ventas: { l: 0.68, c: 0.17, h: 50 },
  consulta_rag: { l: 0.62, c: 0.14, h: 185 },
  pase_humano: { l: 0.65, c: 0.17, h: 16 },
  validacion_pago: { l: 0.65, c: 0.15, h: 150 },
  remarketing: { l: 0.62, c: 0.16, h: 20 },
  entrega: { l: 0.65, c: 0.13, h: 130 },
  google_sheets: { l: 0.6, c: 0.12, h: 140 },
};

export interface NodeColors {
  solid: string;
  soft: string;
  ring: string;
  text: string;
}

export function nodeColors(type: FlowV3NodeType): NodeColors {
  const t = NODE_HUE[type] ?? NODE_HUE.finalizar;
  const solid = `oklch(${t.l} ${t.c} ${t.h})`;
  return {
    solid,
    soft: `oklch(${t.l} ${t.c} ${t.h} / 0.14)`,
    ring: `oklch(${t.l} ${t.c} ${t.h} / 0.45)`,
    text: `color-mix(in oklch, ${solid}, var(--foreground) 38%)`,
  };
}

// ============================================================
// Topología: entrada / terminal / puertos de salida
// ============================================================

/** `inicio` es el único nodo sin puerto de entrada. */
export function acceptsInput(type: FlowV3NodeType): boolean {
  return type !== 'inicio';
}

/** `finalizar` (y `pase_humano` en fases futuras) no tiene salidas. */
export function isTerminal(type: FlowV3NodeType): boolean {
  return type === 'finalizar' || type === 'pase_humano';
}

/**
 * Puertos de salida de un nodo, derivados de su config. El `id` de cada
 * puerto es ESTABLE (para menú = `option:<option_id>`, nunca el índice) y es
 * lo que un edge referencia como `sourcePort`.
 */
export function outputPorts(node: CatalogNode): FlowV3Port[] {
  const cfg = node.config;
  switch (node.type) {
    case 'inicio':
    case 'contenido':
      return [{ id: 'next', label: 'Siguiente' }];

    case 'menu': {
      const options = Array.isArray(cfg.options)
        ? (cfg.options as Array<Record<string, unknown>>)
        : [];
      const ports: FlowV3Port[] = options
        .filter((o) => typeof o.option_id === 'string' && o.option_id)
        .map((o) => ({
          id: `option:${o.option_id as string}`,
          label: typeof o.label === 'string' && o.label ? (o.label as string) : (o.option_id as string),
        }));
      ports.push({ id: 'no_reply', label: 'Sin respuesta', kind: 'warning' });
      return ports;
    }

    case 'espera': {
      const mode = cfg.wait_mode === 'reply' ? 'reply' : 'fixed';
      if (mode === 'reply') {
        return [
          { id: 'replied', label: 'Respondió', kind: 'success' },
          { id: 'timeout', label: 'Sin respuesta', kind: 'warning' },
        ];
      }
      return [{ id: 'continue', label: 'Continuar' }];
    }

    case 'condicion':
      return [
        { id: 'true', label: 'Sí', kind: 'success' },
        { id: 'false', label: 'No', kind: 'error' },
      ];

    case 'finalizar':
      return [];

    default:
      // Tipos aún no implementados en esta fase: una salida genérica.
      return isTerminal(node.type) ? [] : [{ id: 'next', label: 'Siguiente' }];
  }
}

// ============================================================
// Resumen de una línea (cuerpo de la tarjeta del nodo)
// ============================================================
function truncate(s: string, max = 60): string {
  const clean = s.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : clean.slice(0, max - 1) + '…';
}

export function summarize(node: CatalogNode): string | null {
  const cfg = node.config;
  switch (node.type) {
    case 'contenido': {
      const text = typeof cfg.text === 'string' ? cfg.text : '';
      return text.trim() ? truncate(text) : null;
    }
    case 'menu': {
      const options = Array.isArray(cfg.options) ? cfg.options : [];
      const body = typeof cfg.body_text === 'string' ? cfg.body_text : '';
      const count = `${options.length} opción${options.length === 1 ? '' : 'es'}`;
      return body.trim() ? `${truncate(body, 40)} · ${count}` : count;
    }
    case 'espera': {
      if (cfg.wait_mode === 'reply') return 'Esperar respuesta del cliente';
      const amount = typeof cfg.wait_amount === 'number' ? cfg.wait_amount : 0;
      const unitLabel: Record<string, string> = {
        minutes: amount === 1 ? 'minuto' : 'minutos',
        hours: amount === 1 ? 'hora' : 'horas',
        days: amount === 1 ? 'día' : 'días',
      };
      const unit = typeof cfg.wait_unit === 'string' ? cfg.wait_unit : 'minutes';
      return `Esperar ${amount} ${unitLabel[unit] ?? 'minutos'}`;
    }
    case 'condicion': {
      const key = typeof cfg.subject_key === 'string' ? cfg.subject_key : '';
      const op = typeof cfg.operator === 'string' ? cfg.operator : '';
      if (!key) return null;
      const value = typeof cfg.value === 'string' ? cfg.value : '';
      const opLabel: Record<string, string> = {
        equals: '=',
        contains: 'contiene',
        present: 'existe',
        absent: 'no existe',
      };
      const showVal = op === 'equals' || op === 'contains';
      return `${truncate(key, 24)} ${opLabel[op] ?? op}${showVal && value ? ` "${truncate(value, 20)}"` : ''}`;
    }
    default:
      return null;
  }
}
