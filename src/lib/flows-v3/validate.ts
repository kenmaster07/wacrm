/**
 * Validación en vivo del grafo de un flujo v3 — capa PURA (sin React),
 * testeable en aislamiento.
 *
 * NO bloquea nada en esta fase (no hay acción "Publicar" todavía); es
 * informativa, se muestra en el panel inferior del editor. Cubre solo los 6
 * tipos de nodo de esta fase. Mensajes en español, con `node_id`/`field` para
 * que el editor pueda resaltar el nodo/campo exacto.
 */

import type { FlowV3Graph, FlowV3Node } from './types';
import { isTerminal, outputPorts } from './node-catalog';

export interface ValidationIssue {
  severity: 'error' | 'warning';
  scope: 'flow' | 'node';
  node_id?: string;
  field?: string;
  message: string;
}

/** Slug estable de un option_id (mismo criterio que el inspector del menú). */
const VAR_KEY_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export function validateFlowV3Graph(graph: FlowV3Graph): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const { nodes, edges, entryNodeId } = graph;

  // Índice: puertos con al menos una conexión saliente, por nodo.
  const connectedPorts = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!connectedPorts.has(e.source)) connectedPorts.set(e.source, new Set());
    connectedPorts.get(e.source)!.add(e.sourcePort);
  }
  const nodeIds = new Set(nodes.map((n) => n.id));

  // ---- Nodo Inicio: exactamente uno ----
  const startNodes = nodes.filter((n) => n.type === 'inicio');
  if (startNodes.length === 0) {
    issues.push({
      severity: 'error',
      scope: 'flow',
      message: 'El flujo necesita un nodo de Inicio.',
    });
  } else if (startNodes.length > 1) {
    for (const n of startNodes) {
      issues.push({
        severity: 'error',
        scope: 'node',
        node_id: n.id,
        message: 'Solo puede existir un nodo de Inicio.',
      });
    }
  } else {
    // Un solo Inicio: debe ser el nodo de entrada y tener salida.
    const start = startNodes[0];
    if (entryNodeId && entryNodeId !== start.id) {
      issues.push({
        severity: 'warning',
        scope: 'flow',
        message: 'El nodo de entrada debería ser el nodo de Inicio.',
      });
    }
    if (!(connectedPorts.get(start.id)?.size)) {
      issues.push({
        severity: 'error',
        scope: 'node',
        node_id: start.id,
        message: 'El nodo de Inicio debe conectar a un nodo siguiente.',
      });
    }
  }

  // ---- entryNodeId válido ----
  if (entryNodeId && !nodeIds.has(entryNodeId)) {
    issues.push({
      severity: 'error',
      scope: 'flow',
      message: 'El nodo de entrada no existe en el flujo.',
    });
  }

  // ---- Reglas por nodo ----
  for (const n of nodes) {
    issues.push(...validateNode(n, connectedPorts.get(n.id) ?? new Set()));
  }

  // ---- Alcanzabilidad desde la entrada ----
  const entry = entryNodeId ?? startNodes[0]?.id ?? null;
  if (entry && nodeIds.has(entry)) {
    const reached = reachableFrom(entry, nodes, edges);
    for (const n of nodes) {
      if (!reached.has(n.id)) {
        issues.push({
          severity: 'warning',
          scope: 'node',
          node_id: n.id,
          message: 'Este nodo no es alcanzable desde el nodo de entrada.',
        });
      }
    }
  }

  return issues;
}

function validateNode(
  node: FlowV3Node,
  connected: Set<string>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const cfg = node.config;

  // Regla general: un nodo NO terminal debería tener alguna salida conectada.
  if (!isTerminal(node.type) && node.type !== 'inicio' && connected.size === 0) {
    issues.push({
      severity: 'warning',
      scope: 'node',
      node_id: node.id,
      message: 'Este nodo no está conectado a ningún destino.',
    });
  }

  switch (node.type) {
    case 'contenido': {
      const text = typeof cfg.text === 'string' ? cfg.text : '';
      if (!text.trim()) {
        issues.push({
          severity: 'error',
          scope: 'node',
          node_id: node.id,
          field: 'text',
          message: 'El nodo de Contenido necesita un texto.',
        });
      }
      break;
    }

    case 'menu': {
      const body = typeof cfg.body_text === 'string' ? cfg.body_text : '';
      if (!body.trim()) {
        issues.push({
          severity: 'error',
          scope: 'node',
          node_id: node.id,
          field: 'body_text',
          message: 'El menú necesita un texto.',
        });
      }
      const options = Array.isArray(cfg.options)
        ? (cfg.options as Array<Record<string, unknown>>)
        : [];
      if (options.length === 0) {
        issues.push({
          severity: 'error',
          scope: 'node',
          node_id: node.id,
          field: 'options',
          message: 'El menú necesita al menos una opción.',
        });
      }
      const seen = new Set<string>();
      options.forEach((o, i) => {
        const oid = typeof o.option_id === 'string' ? o.option_id : '';
        if (!oid) {
          issues.push({
            severity: 'error',
            scope: 'node',
            node_id: node.id,
            field: `options.${i}.option_id`,
            message: `La opción ${i + 1} necesita un identificador estable.`,
          });
        } else if (seen.has(oid)) {
          issues.push({
            severity: 'error',
            scope: 'node',
            node_id: node.id,
            field: `options.${i}.option_id`,
            message: `Identificador de opción duplicado: "${oid}".`,
          });
        }
        if (oid) seen.add(oid);
        if (typeof o.label !== 'string' || !o.label.trim()) {
          issues.push({
            severity: 'error',
            scope: 'node',
            node_id: node.id,
            field: `options.${i}.label`,
            message: `La opción ${i + 1} necesita una etiqueta.`,
          });
        }
        // Opción sin conexión → advertencia (no bloquea).
        if (oid && !connected.has(`option:${oid}`)) {
          issues.push({
            severity: 'warning',
            scope: 'node',
            node_id: node.id,
            field: `options.${i}`,
            message: `La opción "${typeof o.label === 'string' ? o.label : oid}" no está conectada a ningún nodo.`,
          });
        }
      });
      break;
    }

    case 'espera': {
      const mode = cfg.wait_mode === 'reply' ? 'reply' : 'fixed';
      if (mode === 'fixed') {
        const amount = cfg.wait_amount;
        if (typeof amount !== 'number' || amount <= 0) {
          issues.push({
            severity: 'error',
            scope: 'node',
            node_id: node.id,
            field: 'wait_amount',
            message: 'La espera de tiempo fijo necesita un valor mayor que 0.',
          });
        }
      } else {
        // Modo respuesta: ambos puertos deberían conectar.
        for (const [port, label] of [
          ['replied', 'Respondió'],
          ['timeout', 'Sin respuesta'],
        ] as const) {
          if (!connected.has(port)) {
            issues.push({
              severity: 'warning',
              scope: 'node',
              node_id: node.id,
              field: port,
              message: `La salida "${label}" de la espera no está conectada.`,
            });
          }
        }
      }
      break;
    }

    case 'condicion': {
      const subject = typeof cfg.subject === 'string' ? cfg.subject : '';
      if (!['var', 'tag', 'contact_field'].includes(subject)) {
        issues.push({
          severity: 'error',
          scope: 'node',
          node_id: node.id,
          field: 'subject',
          message: 'La condición necesita un sujeto (variable, etiqueta o campo).',
        });
      }
      const key = typeof cfg.subject_key === 'string' ? cfg.subject_key : '';
      if (!key.trim()) {
        issues.push({
          severity: 'error',
          scope: 'node',
          node_id: node.id,
          field: 'subject_key',
          message: 'La condición necesita un identificador de sujeto.',
        });
      } else if (subject === 'var' && !VAR_KEY_RE.test(key)) {
        issues.push({
          severity: 'warning',
          scope: 'node',
          node_id: node.id,
          field: 'subject_key',
          message: `"${key}" no parece un nombre de variable válido.`,
        });
      }
      const op = typeof cfg.operator === 'string' ? cfg.operator : '';
      if (!['equals', 'contains', 'present', 'absent'].includes(op)) {
        issues.push({
          severity: 'error',
          scope: 'node',
          node_id: node.id,
          field: 'operator',
          message: 'La condición necesita un operador.',
        });
      }
      for (const [port, label] of [
        ['true', 'Sí'],
        ['false', 'No'],
      ] as const) {
        if (!connected.has(port)) {
          issues.push({
            severity: 'warning',
            scope: 'node',
            node_id: node.id,
            field: port,
            message: `La rama "${label}" de la condición no está conectada.`,
          });
        }
      }
      break;
    }

    case 'inicio':
    case 'finalizar':
    default:
      break;
  }

  return issues;
}

/** BFS por los puertos de salida reales de cada nodo. Exportada para tests. */
export function reachableFrom(
  entryId: string,
  nodes: FlowV3Node[],
  edges: FlowV3Graph['edges'],
): Set<string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const visited = new Set<string>();
  const queue = [entryId];
  while (queue.length) {
    const id = queue.shift()!;
    if (visited.has(id) || !byId.has(id)) continue;
    visited.add(id);
    const node = byId.get(id)!;
    // Solo seguir por puertos declarados por el tipo (ignora edges colgantes
    // a puertos que ya no existen, p. ej. una opción de menú borrada).
    const validPorts = new Set(
      outputPorts({ id: node.id, type: node.type, config: node.config }).map(
        (p) => p.id,
      ),
    );
    for (const e of edges) {
      if (
        e.source === id &&
        validPorts.has(e.sourcePort) &&
        !visited.has(e.target)
      ) {
        queue.push(e.target);
      }
    }
  }
  return visited;
}
