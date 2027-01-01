// @vitest-environment jsdom

import { act, StrictMode, useEffect, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSession, createWorkspace, type TerminalSize, type TransportEvents } from '../index.js';
import { TerminalLayout } from './TerminalLayout.js';
import { WorkspaceProvider } from './provider.js';

const { write, clear } = vi.hoisted(() => ({ write: vi.fn(), clear: vi.fn() }));
vi.mock('@virgo-terminal/react', () => ({
  Terminal({ onReady }: { onReady(screen: unknown): void }) {
    const ready = useRef(onReady);
    useEffect(() => {
      ready.current({ cols: 93, rows: 32, write, clear, focus() {} });
    }, []);
    return <div data-screen="" />;
  },
}));

let root: Root;
let container: HTMLElement;
const observers = new Set<() => void>();

function measure() {
  act(() => { observers.forEach(callback => callback()); });
  act(() => vi.advanceTimersToNextFrame());
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly callback: () => void) {}
    observe() { observers.add(this.callback); }
    disconnect() { observers.delete(this.callback); }
  });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return this.closest('[hidden]') ? 0 : 800;
  });
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(500);
  container = document.createElement('main');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  observers.clear();
});

it('keeps one screen and output subscription through Strict Mode, layout changes and reattachment', async () => {
  const connect = vi.fn((_size: TerminalSize, events: TransportEvents) => {
    events.connected();
    events.output('ready');
  });
  const disconnect = vi.fn();
  const workspace = createWorkspace({ createTransport: () => ({ connect, disconnect }) });
  const first = workspace.createTerminal();
  act(() => root.render(
    <StrictMode>
      <WorkspaceProvider workspace={workspace}>
        <TerminalLayout />
      </WorkspaceProvider>
    </StrictMode>,
  ));
  expect(connect).not.toHaveBeenCalled();
  measure();
  expect(connect).toHaveBeenCalledExactlyOnceWith({ cols: 93, rows: 32 }, expect.anything());
  expect(write).toHaveBeenCalledExactlyOnceWith('ready');
  const screen = container.querySelector('[data-screen]')!;
  const events = connect.mock.lastCall![1];
  act(() => { first.split('right').maximize(); });
  measure();
  expect(screen.closest('[hidden]')).toBeTruthy();
  await act(async () => { await first.close({ session: 'keep' }); });
  events.output('in background');
  act(() => { workspace.attach(first.session.id).clear(); });
  measure();
  expect(screen.isConnected).toBe(true);
  expect(screen.closest('[hidden]')).toBeNull();
  expect(clear).toHaveBeenCalledOnce();
  expect(connect).toHaveBeenCalledTimes(2);
  expect(write.mock.calls.flat()).toEqual(['ready', 'ready', 'in background']);
  act(() => root.render(null));
  events.output('no view');
  expect(write).toHaveBeenCalledTimes(3);
  expect(disconnect).not.toHaveBeenCalled();
  await workspace.dispose();
  expect(disconnect).toHaveBeenCalledTimes(2);
});

it('dismisses the context menu on a primary press inside its terminal without consuming the press', async () => {
  const workspace = createWorkspace({ createTransport: () => ({ connect() {}, disconnect() {} }) });
  workspace.createTerminal();
  act(() => root.render(
    <WorkspaceProvider workspace={workspace}>
      <TerminalLayout />
    </WorkspaceProvider>,
  ));
  measure();
  const screen = container.querySelector('[data-screen]')!;
  const press = vi.fn();
  screen.addEventListener('pointerdown', press);
  act(() => { screen.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 })); });
  expect(document.querySelector('[role="menu"]')).not.toBeNull();
  const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
  act(() => { screen.dispatchEvent(event); });
  expect(document.querySelector('[role="menu"]')).toBeNull();
  expect(press).toHaveBeenCalledOnce();
  expect(event.defaultPrevented).toBe(false);
  await act(async () => workspace.dispose());
});

it('dismisses a menu on fullscreen exit even when the browser consumes Escape', async () => {
  const workspace = createWorkspace({ createTransport: () => ({ connect() {}, disconnect() {} }) });
  workspace.createTerminal();
  act(() => root.render(
    <WorkspaceProvider workspace={workspace}>
      <TerminalLayout />
    </WorkspaceProvider>,
  ));
  measure();
  const screen = container.querySelector('[data-screen]')!;
  let fullscreen: Element | null = container;
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreen });
  try {
    act(() => { screen.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 })); });
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    fullscreen = null;
    act(() => { document.dispatchEvent(new Event('fullscreenchange')); });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(container.querySelector('[data-screen]')).toBe(screen);
  } finally {
    Reflect.deleteProperty(document, 'fullscreenElement');
    await act(async () => workspace.dispose());
  }
});

it('leaves borrowed sessions idle and hides creation controls without a factory', async () => {
  const connect = vi.fn();
  const session = createSession({ transport: { connect, disconnect() {} } });
  const workspace = createWorkspace();
  workspace.createTerminal({ session });
  act(() => root.render(
    <WorkspaceProvider workspace={workspace}>
      <TerminalLayout />
    </WorkspaceProvider>,
  ));
  measure();
  const trigger = container.querySelector('.vtw-trigger')!;
  expect(container.querySelector('button')).toBeNull();
  act(() => { trigger.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 })); });
  expect(document.body.textContent).not.toContain('Split');
  expect(document.body.textContent).toContain('Close pane');
  expect(connect).not.toHaveBeenCalled();
  await act(async () => workspace.dispose());
  expect(container.querySelector('button')).toBeNull();
  expect(session.getSnapshot().status).toBe('idle');
});
