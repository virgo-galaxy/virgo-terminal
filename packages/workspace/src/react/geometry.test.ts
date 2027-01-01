import { expect, it } from 'vitest';
import type { LayoutNode } from '../index.js';
import { arrange } from './geometry.js';

it('stacks a mixed split tree only while it does not fit', () => {
  const root: LayoutNode = {
    type: 'split', id: 'columns', axis: 'x', ratio: 0.4,
    first: { type: 'pane', id: 'a' },
    second: {
      type: 'split', id: 'rows', axis: 'y', ratio: 0.6,
      first: { type: 'pane', id: 'b' },
      second: { type: 'pane', id: 'c' },
    },
  };
  const desktop = arrange(root, 906, 720);
  expect(desktop.panes.get('a')?.width).toBe(360);
  expect(arrange(root, 362, 720).dividers[0]?.axis).toBe('x');
  for (const width of [361, 270, 160]) {
    const layout = arrange(root, width, 250);
    expect(layout.width).toBe(width);
    expect(layout.height).toBe(312);
    expect(layout.dividers.map(d => d.axis)).toEqual(['y', 'y']);
    expect([...layout.panes.keys()]).toEqual(['a', 'b', 'c']);
    expect([...layout.panes.values()]).toEqual([0, 106, 212].map(top => ({ left: 0, top, width, height: 100 })));
  }
  expect(arrange(root, 906, 720)).toEqual(desktop);
});
