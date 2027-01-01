export type Direction = 'left' | 'right' | 'up' | 'down';

export type LayoutNode =
  | { readonly type: 'pane'; readonly id: string }
  | {
    readonly type: 'split';
    readonly id: string;
    readonly axis: 'x' | 'y';
    readonly ratio: number;
    readonly first: LayoutNode;
    readonly second: LayoutNode;
  };

export interface WorkspaceTab {
  readonly id: string;
  readonly title: string;
  readonly root: LayoutNode;
  readonly activePaneId: string;
  readonly maximizedPaneId: string | null;
}

export function paneIds(node: LayoutNode): string[] {
  return node.type === 'pane' ? [node.id] : [...paneIds(node.first), ...paneIds(node.second)];
}

export function editTree(node: LayoutNode, id: string, replace: (current: LayoutNode) => LayoutNode | null): LayoutNode | null {
  if (node.id === id) return replace(node);
  if (node.type === 'pane') return node;
  const first = editTree(node.first, id, replace);
  const second = editTree(node.second, id, replace);
  if (!first || !second) return first ?? second;
  return first === node.first && second === node.second ? node : { ...node, first, second };
}

export function splitTree(root: LayoutNode, target: string, pane: LayoutNode, splitId: string, direction: Direction) {
  const before = direction === 'left' || direction === 'up';
  return editTree(root, target, current => ({
    type: 'split', id: splitId, ratio: 0.5,
    axis: direction === 'left' || direction === 'right' ? 'x' : 'y',
    first: before ? pane : current,
    second: before ? current : pane,
  }))!;
}

export function withoutPane(tab: WorkspaceTab, id: string): WorkspaceTab | null {
  const root = editTree(tab.root, id, () => null);
  if (!root) return null;
  const ids = paneIds(root);
  const next = ids[Math.min(paneIds(tab.root).indexOf(id), ids.length - 1)]!;
  return {
    ...tab, root,
    activePaneId: tab.activePaneId === id ? next : tab.activePaneId,
    maximizedPaneId: tab.maximizedPaneId === id ? null : tab.maximizedPaneId,
  };
}
