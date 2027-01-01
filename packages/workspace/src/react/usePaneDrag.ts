import { useEffect, useRef, type PointerEvent } from 'react';
import type { Direction, TerminalController } from '../index.js';
import { useWorkspace } from './provider.js';

/** Only capture modified primary drags. Ordinary pointer gestures belong to xterm. */
export function usePaneDrag(controller: TerminalController | null, enabled: boolean) {
  const workspace = useWorkspace();
  const target = useRef<HTMLElement | null>(null);

  function reset() {
    if (target.current) delete target.current.dataset.drop;
    target.current = null;
  }

  useEffect(() => reset, [controller, enabled]);

  function preview(event: PointerEvent<HTMLElement>) {
    const handle = event.currentTarget;
    if (!enabled || !controller || !handle.hasPointerCapture(event.pointerId)) return;
    const { clientX, clientY } = event;
    const over = handle.ownerDocument.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-pane]');
    if (!over || over === handle || over.closest('.vtw-canvas') !== handle.closest('.vtw-canvas')) {
      reset();
      return;
    }
    const rect = over.getBoundingClientRect();
    const x = (clientX - rect.left) / rect.width - 0.5;
    const y = (clientY - rect.top) / rect.height - 0.5;
    const side: Direction = Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : (y < 0 ? 'up' : 'down');
    if (target.current !== over) reset();
    target.current = over;
    over.dataset.drop = side;
    return { beside: over.dataset.pane!, side };
  }

  return {
    onPointerDownCapture(event: PointerEvent<HTMLElement>) {
      if (!enabled || !controller || !event.altKey || !event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: preview,
    onLostPointerCapture: reset,
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const placement = preview(event);
      reset();
      if (placement && controller) workspace.movePane(controller.id, placement);
    },
  };
}
