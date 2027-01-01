import type { LayoutNode } from '../index.js';

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Divider extends Rect {
  id: string;
  axis: 'x' | 'y';
  start: number;
  length: number;
  ratio: number;
  min: number;
  max: number;
}

const gap = 6;

function measure(node: LayoutNode, bounds: Map<string, { width: number; height: number }>): { width: number; height: number } {
  let size;
  if (node.type === 'pane') size = { width: 178, height: 100 };
  else {
    const a = measure(node.first, bounds);
    const b = measure(node.second, bounds);
    size = node.axis === 'x'
      ? { width: a.width + gap + b.width, height: Math.max(a.height, b.height) }
      : { width: Math.max(a.width, b.width), height: a.height + gap + b.height };
  }
  bounds.set(node.id, size);
  return size;
}

// Only change the projection. Widening the viewport restores the original axes and ratios.
function stack(node: LayoutNode): LayoutNode {
  if (node.type === 'pane') return node;
  return { ...node, axis: 'y', first: stack(node.first), second: stack(node.second) };
}

/** A flat set of coordinates keeps React parents stable through tree edits. */
export function arrange(root: LayoutNode | undefined, width: number, height: number) {
  const panes = new Map<string, Rect>();
  const dividers: Divider[] = [];
  const bounds = new Map<string, { width: number; height: number }>();

  function visit(node: LayoutNode, rect: Rect) {
    if (node.type === 'pane') {
      panes.set(node.id, rect);
      return;
    }
    const { axis, id } = node;
    const size = axis === 'x' ? 'width' : 'height';
    const offset = axis === 'x' ? 'left' : 'top';
    const start = rect[offset];
    const length = rect[size] - gap;
    const min = bounds.get(node.first.id)![size];
    const max = length - bounds.get(node.second.id)![size];
    const cut = Math.max(min, Math.min(max, Math.round(length * node.ratio)));
    dividers.push({
      ...rect, [offset]: start + cut, [size]: gap,
      axis, id, start, length, ratio: cut / length, min: min / length, max: max / length,
    });
    visit(node.first, { ...rect, [size]: cut });
    visit(node.second, { ...rect, [size]: length - cut, [offset]: start + cut + gap });
  }

  if (root) {
    let minimum = measure(root, bounds);
    if (width < minimum.width && root.type === 'split') {
      root = stack(root);
      minimum = measure(root, bounds);
    }
    height = Math.max(minimum.height, height);
    visit(root, { left: 0, top: 0, width, height });
  }
  return { width, height, panes, dividers };
}
