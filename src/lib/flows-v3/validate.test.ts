import { describe, it, expect } from 'vitest';

import { validateFlowV3Graph, reachableFrom } from './validate';
import type { FlowV3Graph, FlowV3Node } from './types';

function node(
  id: string,
  type: FlowV3Node['type'],
  config: Record<string, unknown> = {},
): FlowV3Node {
  return { id, type, config, position: { x: 0, y: 0 } };
}

function graph(partial: Partial<FlowV3Graph>): FlowV3Graph {
  return {
    nodes: [],
    edges: [],
    entryNodeId: null,
    ...partial,
  };
}

describe('validateFlowV3Graph', () => {
  it('exige exactamente un nodo Inicio', () => {
    const none = validateFlowV3Graph(graph({ nodes: [node('a', 'contenido', { text: 'x' })] }));
    expect(none.some((i) => i.message.includes('nodo de Inicio'))).toBe(true);

    const two = validateFlowV3Graph(
      graph({ nodes: [node('a', 'inicio'), node('b', 'inicio')] }),
    );
    expect(two.filter((i) => i.message.includes('Solo puede existir un')).length).toBe(2);
  });

  it('el Inicio debe tener una conexión de salida', () => {
    const g = graph({
      nodes: [node('s', 'inicio'), node('f', 'finalizar')],
      entryNodeId: 's',
    });
    const issues = validateFlowV3Graph(g);
    expect(
      issues.some(
        (i) => i.node_id === 's' && i.message.includes('conectar a un nodo siguiente'),
      ),
    ).toBe(true);
  });

  it('un flujo bien formado no tiene errores', () => {
    const g = graph({
      nodes: [node('s', 'inicio'), node('c', 'contenido', { text: 'Hola' }), node('f', 'finalizar')],
      edges: [
        { id: 'e1', source: 's', sourcePort: 'next', target: 'c' },
        { id: 'e2', source: 'c', sourcePort: 'next', target: 'f' },
      ],
      entryNodeId: 's',
    });
    const errors = validateFlowV3Graph(g).filter((i) => i.severity === 'error');
    expect(errors).toEqual([]);
  });

  it('contenido sin texto es un error', () => {
    const g = graph({
      nodes: [node('s', 'inicio'), node('c', 'contenido', { text: '' })],
      edges: [{ id: 'e1', source: 's', sourcePort: 'next', target: 'c' }],
      entryNodeId: 's',
    });
    expect(
      validateFlowV3Graph(g).some(
        (i) => i.node_id === 'c' && i.field === 'text' && i.severity === 'error',
      ),
    ).toBe(true);
  });

  it('menú detecta option_id duplicado', () => {
    const g = graph({
      nodes: [
        node('s', 'inicio'),
        node('m', 'menu', {
          body_text: 'Elige',
          options: [
            { option_id: 'x', label: 'A' },
            { option_id: 'x', label: 'B' },
          ],
        }),
      ],
      edges: [{ id: 'e1', source: 's', sourcePort: 'next', target: 'm' }],
      entryNodeId: 's',
    });
    expect(
      validateFlowV3Graph(g).some((i) => i.message.includes('duplicado')),
    ).toBe(true);
  });

  it('espera fixed exige wait_amount > 0', () => {
    const g = graph({
      nodes: [
        node('s', 'inicio'),
        node('w', 'espera', { wait_mode: 'fixed', wait_amount: 0 }),
      ],
      edges: [{ id: 'e1', source: 's', sourcePort: 'next', target: 'w' }],
      entryNodeId: 's',
    });
    expect(
      validateFlowV3Graph(g).some(
        (i) => i.node_id === 'w' && i.field === 'wait_amount' && i.severity === 'error',
      ),
    ).toBe(true);
  });

  it('marca nodos inalcanzables como advertencia', () => {
    const g = graph({
      nodes: [
        node('s', 'inicio'),
        node('c', 'contenido', { text: 'x' }),
        node('orphan', 'contenido', { text: 'y' }),
      ],
      edges: [{ id: 'e1', source: 's', sourcePort: 'next', target: 'c' }],
      entryNodeId: 's',
    });
    expect(
      validateFlowV3Graph(g).some(
        (i) => i.node_id === 'orphan' && i.message.includes('no es alcanzable'),
      ),
    ).toBe(true);
  });
});

describe('reachableFrom', () => {
  it('sigue solo por puertos válidos', () => {
    const nodes = [node('s', 'inicio'), node('c', 'contenido', { text: 'x' })];
    const edges = [
      { id: 'e1', source: 's', sourcePort: 'next', target: 'c' },
      // edge colgante por un puerto inexistente en 's' → se ignora
      { id: 'e2', source: 's', sourcePort: 'ghost', target: 'nowhere' },
    ];
    const reached = reachableFrom('s', nodes, edges);
    expect(reached.has('s')).toBe(true);
    expect(reached.has('c')).toBe(true);
    expect(reached.has('nowhere')).toBe(false);
  });
});
