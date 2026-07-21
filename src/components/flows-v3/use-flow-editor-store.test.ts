import { describe, it, expect, beforeEach } from 'vitest';

import { useFlowEditorStore } from './use-flow-editor-store';

// Estado inicial limpio antes de cada test (el store es un singleton).
beforeEach(() => {
  useFlowEditorStore.getState().loadGraph(null);
});

function s() {
  return useFlowEditorStore.getState();
}

describe('use-flow-editor-store', () => {
  it('addNode agrega un nodo y marca el primer inicio como entrada', () => {
    const id = s().addNode('inicio', { x: 0, y: 0 });
    expect(s().nodes).toHaveLength(1);
    expect(s().entryNodeId).toBe(id);
    expect(s().dirty).toBe(true);
  });

  it('updateNodeConfig mezcla el patch en la config del nodo', () => {
    const id = s().addNode('contenido', { x: 0, y: 0 });
    s().updateNodeConfig(id, { text: 'Hola' });
    expect(s().nodes[0].data.config.text).toBe('Hola');
  });

  it('removeNode elimina el nodo y sus edges asociados', () => {
    const a = s().addNode('inicio', { x: 0, y: 0 });
    const b = s().addNode('finalizar', { x: 100, y: 0 });
    s().onConnect({ source: a, target: b, sourceHandle: 'next', targetHandle: null });
    expect(s().edges).toHaveLength(1);
    s().removeNode(b);
    expect(s().nodes.map((n) => n.id)).toEqual([a]);
    expect(s().edges).toHaveLength(0); // edge colgante eliminado
  });

  it('toGraph/loadGraph hacen round-trip sin pérdida', () => {
    const a = s().addNode('inicio', { x: 10, y: 20 });
    const b = s().addNode('contenido', { x: 200, y: 20 }, { text: 'Hola' });
    s().onConnect({ source: a, target: b, sourceHandle: 'next', targetHandle: null });
    const g1 = s().toGraph();

    s().loadGraph(g1);
    const g2 = s().toGraph();
    expect(g2.nodes).toEqual(g1.nodes);
    expect(g2.edges).toEqual(g1.edges);
    expect(g2.entryNodeId).toBe(g1.entryNodeId);
  });

  it('el puerto del edge (sourcePort) sobrevive al round-trip', () => {
    const a = s().addNode('condicion', { x: 0, y: 0 });
    const b = s().addNode('finalizar', { x: 100, y: 0 });
    s().onConnect({ source: a, target: b, sourceHandle: 'true', targetHandle: null });
    const g = s().toGraph();
    expect(g.edges[0].sourcePort).toBe('true');
    s().loadGraph(g);
    // Tras recargar, el sourceHandle interno se reconstruye desde sourcePort.
    expect(s().edges[0].sourceHandle).toBe('true');
  });

  it('undo/redo restauran el estado', () => {
    const a = s().addNode('inicio', { x: 0, y: 0 });
    s().addNode('contenido', { x: 100, y: 0 });
    expect(s().nodes).toHaveLength(2);
    s().undo();
    expect(s().nodes).toHaveLength(1);
    expect(s().nodes[0].id).toBe(a);
    s().redo();
    expect(s().nodes).toHaveLength(2);
  });

  it('copy/paste crea copias con ids nuevos', () => {
    const a = s().addNode('contenido', { x: 0, y: 0 }, { text: 'Original' });
    s().setSelectedNodeIds([a]);
    s().copySelected();
    s().paste();
    expect(s().nodes).toHaveLength(2);
    const ids = s().nodes.map((n) => n.id);
    expect(new Set(ids).size).toBe(2); // ids distintos
    expect(s().nodes[1].data.config.text).toBe('Original'); // config copiada
  });

  it('markSaved limpia dirty; loadGraph reinicia revision', () => {
    s().addNode('inicio', { x: 0, y: 0 });
    expect(s().dirty).toBe(true);
    s().markSaved();
    expect(s().dirty).toBe(false);
    s().loadGraph(null);
    expect(s().revision).toBe(0);
    expect(s().dirty).toBe(false);
  });

  it('pruneDanglingEdges elimina edges de puertos inexistentes', () => {
    const a = s().addNode('menu', { x: 0, y: 0 }, {
      body_text: 'Elige',
      options: [{ option_id: 'x', label: 'X' }],
    });
    const b = s().addNode('finalizar', { x: 100, y: 0 });
    s().onConnect({ source: a, target: b, sourceHandle: 'option:x', targetHandle: null });
    expect(s().edges).toHaveLength(1);
    // Quitar la opción 'x' → el puerto option:x deja de existir.
    s().updateNodeConfig(a, { options: [] });
    s().pruneDanglingEdges();
    expect(s().edges).toHaveLength(0);
  });
});
