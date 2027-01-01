import { Button, ContextMenu } from '@virgo-design/ui';
import { Terminal, type TerminalProps } from '@virgo-terminal/react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { SessionEntry } from '../index.js';
import { PaneMenu } from './PaneMenu.js';
import { usePaneDrag } from './usePaneDrag.js';
import { useWorkspaceMenu } from './useWorkspaceMenu.js';
import { arrange, type Divider, type Rect } from './geometry.js';
import { useSessionState, useWorkspaceContext, useWorkspaceState } from './provider.js';

export type WorkspaceTerminalProps = Pick<TerminalProps,
  'appearance' | 'scrollback' | 'scrollbar' | 'copyOnSelect' | 'shouldHandleKeyEvent'>;

export interface TerminalLayoutProps {
  terminalProps?: WorkspaceTerminalProps | undefined;
}

interface PaneProps extends TerminalLayoutProps {
  entry: SessionEntry;
  rect: Rect | undefined;
  active: boolean;
  maximized: boolean;
  focusRevision: number;
}

function TerminalPane({ entry, rect, active, maximized, focusRevision, terminalProps }: PaneProps) {
  const { workspace, labels } = useWorkspaceContext();
  const { session, paneId, owned } = entry;
  const controller = paneId ? workspace.getTerminal(paneId) : null;
  const state = useSessionState(session);
  const { trigger, open: menuOpen, onOpenChange: setMenuOpen } = useWorkspaceMenu<HTMLDivElement>();
  const drag = usePaneDrag(controller, !maximized && state.status !== 'closing');
  const screen = useRef<Parameters<NonNullable<TerminalProps['onReady']>>[0] | null>(null);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const terminal = screen.current!;
    const unbind = workspace.bindView(session, { clear: () => terminal.clear() });
    const unsubscribe = session.onOutput(chunk => terminal.write(chunk));
    return () => {
      unsubscribe();
      unbind();
    };
  }, [workspace, session]);

  useEffect(() => {
    const element = host.current!;
    const terminal = screen.current!;
    let frame = 0;
    // Attach the output listener first. Wait for a visible viewport and the first fit.
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!element.clientWidth || !element.clientHeight) return;
        const size = { cols: terminal.cols, rows: terminal.rows };
        if (owned && session.getSnapshot().status === 'idle') session.connect(size);
        else session.resize(size);
      });
    });
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [owned, session]);

  const visible = !!rect;
  useEffect(() => {
    if (!active || !visible) return;
    const element = host.current!;
    const frame = requestAnimationFrame(() => {
      if (element.clientWidth && !element.ownerDocument.activeElement?.closest('[role="tablist"], [role="dialog"], [role="menu"]')) {
        screen.current?.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [active, visible, focusRevision]);

  function activate() {
    if (controller && workspace.getActiveTerminal() !== controller) controller.focus();
  }

  return (
    <section
      className="vtw-pane" style={rect} hidden={!rect} aria-label={entry.title}
      data-active={active || undefined} data-session={session.id}
      data-pane={state.status !== 'closing' ? paneId : undefined}
      {...drag}
    >
      <ContextMenu size="small" className="vtw-context" disabled={!visible || state.status === 'closing'}
        open={menuOpen} onOpenChange={open => {
          setMenuOpen(open);
          if (open) activate();
        }}>
        <ContextMenu.Trigger ref={trigger} className="vtw-trigger" aria-label={entry.title} tabIndex={-1}
          onPointerDownCapture={event => {
            // The whole screen is the trigger, so Virgo's outside-click handler excludes it.
            if (menuOpen && event.button === 0) setMenuOpen(false);
          }}
          onPointerDown={activate}
          onFocus={event => {
            // Virgo restores the trigger after closing a menu. A split may have changed the active pane.
            if (event.target === event.currentTarget) workspace.getActiveTerminal()?.focus();
            else activate();
          }}
          onContextMenuCapture={event => {
            if (event.shiftKey && event.button === 2) event.stopPropagation();
          }}>
          <div className="vtw-screen" ref={host}
            style={{ background: terminalProps?.appearance?.theme?.background ?? '#000' }}>
            <Terminal {...terminalProps} autoFit className="vtw-terminal" readOnly={!state.canInput}
              shouldHandleKeyEvent={event => {
                if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) return false;
                return terminalProps?.shouldHandleKeyEvent?.(event) ?? true;
              }}
              onReady={instance => { screen.current = instance; }}
              onResize={size => {
                if (host.current?.clientWidth && host.current.clientHeight) session.resize(size);
              }}
              onData={data => {
                if (paneId && workspace.getActiveTerminal()?.id === paneId && session.getSnapshot().canInput) {
                  session.sendInput(data);
                }
              }}
            />
          </div>
        </ContextMenu.Trigger>
        <ContextMenu.Content aria-label={entry.title}>
          <PaneMenu entry={entry} />
        </ContextMenu.Content>
      </ContextMenu>
      {['failed', 'exited', 'disconnected'].includes(state.status) && (
        <div className="vtw-outcome" role="status">{labels[state.status]} {state.exitCode}</div>
      )}
    </section>
  );
}

function Splitter({ divider }: { divider: Divider }) {
  const { workspace, labels } = useWorkspaceContext();
  const { id, axis, start, length, ratio, min, max, ...rect } = divider;
  const horizontal = axis === 'x';
  function resize(next: number) {
    workspace.resizeSplit(id, Math.min(max, Math.max(min, next)));
  }
  function drag(event: PointerEvent<HTMLDivElement>) {
    const element = event.currentTarget;
    if (!element.hasPointerCapture(event.pointerId)) return;
    const parent = element.parentElement!.getBoundingClientRect();
    const position = horizontal ? event.clientX - parent.left : event.clientY - parent.top;
    resize((position - start - (horizontal ? rect.width : rect.height) / 2) / length);
  }
  return (
    <div role="separator" tabIndex={0} className="vtw-divider" style={rect} aria-label={labels.resize}
      aria-orientation={horizontal ? 'vertical' : 'horizontal'} aria-valuenow={Math.round(ratio * 100)}
      aria-valuemin={Math.round(min * 100)} aria-valuemax={Math.round(max * 100)}
      onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={drag} onDoubleClick={() => resize(0.5)}
      onKeyDown={event => {
        const decrease = horizontal ? 'ArrowLeft' : 'ArrowUp';
        const increase = horizontal ? 'ArrowRight' : 'ArrowDown';
        if (event.key === decrease) resize(ratio - 0.05);
        else if (event.key === increase) resize(ratio + 0.05);
        else if (event.key === 'Home') resize(min);
        else if (event.key === 'End') resize(max);
        else return;
        event.preventDefault();
      }}
    />
  );
}

export function TerminalLayout({ terminalProps }: TerminalLayoutProps) {
  const { workspace, labels } = useWorkspaceContext();
  const { activeTabId, tabs, sessions, focusRevision } = useWorkspaceState();
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = viewport.current!;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth && element.clientHeight) {
        setSize({ width: element.clientWidth, height: element.clientHeight });
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const tab = tabs.find(t => t.id === activeTabId);
  const root = tab?.maximizedPaneId ? { type: 'pane' as const, id: tab.maximizedPaneId } : tab?.root;
  const layout = arrange(size.width && size.height ? root : undefined, size.width, size.height);
  return (
    <div className="vtw-viewport" ref={viewport}>
      <div className="vtw-canvas" style={{ width: layout.width, height: layout.height }}>
        {sessions.map(entry => (
          <TerminalPane key={entry.session.id} entry={entry} terminalProps={terminalProps}
            rect={entry.paneId ? layout.panes.get(entry.paneId) : undefined}
            active={entry.paneId === tab?.activePaneId} maximized={!!tab?.maximizedPaneId}
            focusRevision={focusRevision} />
        ))}
        {layout.dividers.map(divider => <Splitter key={divider.id} divider={divider} />)}
        {!tab && <div className="vtw-empty">
          <span>{labels.empty}</span>
          {workspace.canCreateTerminal && (
            <Button size="small" onClick={() => workspace.createTerminal()}>{labels.newTerminal}</Button>
          )}
        </div>}
      </div>
    </div>
  );
}
