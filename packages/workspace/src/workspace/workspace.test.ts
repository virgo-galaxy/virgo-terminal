import { describe, expect, it, vi } from 'vitest';
import { createSession, createWorkspace, type TerminalSize, type TransportEvents } from '../index.js';

function setup() {
  const createTransport = vi.fn(() => ({
    connect: vi.fn((_size: TerminalSize, events: TransportEvents) => events.connected()),
    disconnect: vi.fn<() => Promise<void> | void>(), send: vi.fn(),
  }));
  const workspace = createWorkspace({ createTransport });
  const a = workspace.createTerminal({ title: 'A', profile: 'dev' });
  const b = a.split('right', { title: 'B' });
  const c = b.split('down', { title: 'C' });
  for (const t of [a, b, c]) t.session.connect();
  return { workspace, a, b, c, createTransport, hosts: createTransport.mock.results.map(r => r.value as ReturnType<typeof createTransport>) };
}

describe('Workspace', () => {
  it('isolates output and sends only to the addressed session', () => {
    const { a, b, c, hosts } = setup();
    const logA = vi.fn();
    const logB = vi.fn();
    a.session.onOutput(logA);
    b.session.onOutput(logB);
    hosts[0]!.connect.mock.lastCall![1].output('a');
    hosts[1]!.connect.mock.lastCall![1].output('b');
    expect(logA).toHaveBeenCalledExactlyOnceWith('a');
    expect(logB).toHaveBeenCalledExactlyOnceWith('b');
    c.focus();
    a.send('echo');
    expect(hosts[0]!.send).toHaveBeenCalledExactlyOnceWith('echo');
    expect(hosts[2]!.send).not.toHaveBeenCalled();
  });

  it('keeps focus and maximize per tab and preserves identity across tree edits', () => {
    const { workspace, a, b, c, createTransport } = setup();
    const initial = workspace.getSnapshot().tabs[0]!;
    expect(initial.root).toMatchObject({ type: 'split', axis: 'x', second: { axis: 'y' } });
    workspace.resizeSplit(initial.root.id, 0.6);
    a.maximize();
    const d = workspace.createTerminal();
    workspace.activateTab(initial.id);
    expect(workspace.getActiveTerminal()).toBe(a);
    expect(workspace.getSnapshot().tabs[0]).toMatchObject({ maximizedPaneId: a.id, root: { ratio: 0.6 } });
    a.restore();
    workspace.movePane(c.id, { beside: d.id, side: 'left' });
    workspace.movePane(c.id, { beside: b.id, side: 'up' });
    expect(workspace.getActiveTerminal()).toBe(c);
    expect(workspace.getSnapshot().tabs[0]?.root).toMatchObject({ second: { first: { id: c.id } } });
    workspace.movePane(c.id, { side: 'down' });
    expect(workspace.getSnapshot().tabs[0]?.root).toMatchObject({ axis: 'y', second: { id: c.id } });
    expect(createTransport).toHaveBeenCalledTimes(4);
  });

  it('only closes reviewed entries and asks again when an idle session starts', async () => {
    const { workspace } = setup();
    const idle = workspace.createTerminal();
    const plan = workspace.planClose('all');
    const extra = workspace.createTerminal();
    idle.session.connect();
    const result = await workspace.executeClose(plan, { session: 'disconnect' });
    expect(result.status).toBe('needs-decision');
    if (result.status !== 'needs-decision') return;
    expect(result.plan.running).toHaveLength(4);
    await workspace.executeClose(result.plan, { session: 'disconnect' });
    expect(workspace.getActiveTerminal()).toBe(extra);
    expect(workspace.getSnapshot().sessions).toHaveLength(1);
  });

  it('keeps a session in the background but rejects stale controllers', async () => {
    const { workspace, a, b, createTransport, hosts } = setup();
    expect(() => workspace.attach(a.session.id)).toThrow();
    const previous = workspace.getSnapshot();
    expect((await a.close()).status).toBe('needs-decision');
    expect(workspace.getSnapshot()).toBe(previous);
    await a.close({ session: 'keep' });
    expect(() => a.send('oops')).toThrow();
    const restored = workspace.attach(a.session.id, { beside: b.id, side: 'left' });
    expect(restored.session).toBe(a.session);
    expect(restored.id).not.toBe(a.id);
    expect(createTransport).toHaveBeenCalledTimes(3);
    expect(hosts[0]!.disconnect).not.toHaveBeenCalled();
    expect(hosts[0]!.connect).toHaveBeenCalledOnce();
    await restored.close({ session: 'keep' });
    hosts[0]!.connect.mock.lastCall![1].exited(0);
    expect(workspace.attach(a.session.id).session.getSnapshot().status).toBe('exited');
  });

  it('reports per-session failures and retains the failed pane for retry', async () => {
    const { workspace, b, hosts } = setup();
    const error = new Error('host refused');
    hosts[1]!.disconnect.mockRejectedValueOnce(error);
    const target = { tabId: workspace.getSnapshot().activeTabId! };
    const plan = workspace.planClose(target);
    expect(plan.running).toHaveLength(3);
    const result = await workspace.executeClose(plan, { session: 'disconnect' });
    expect(result).toEqual({ status: 'partial', failures: [{ sessionId: b.session.id, error }] });
    expect(b.session.getSnapshot().canInput).toBe(true);
    expect(workspace.getActiveTerminal()).toBe(b);
    expect(workspace.getSnapshot().tabs[0]?.root).toEqual({ type: 'pane', id: b.id });
    await expect(workspace.executeClose(plan, { session: 'disconnect' })).rejects.toThrow();
    await workspace.dispose();
    expect(workspace.getSnapshot().sessions).toHaveLength(0);
  });

  it('includes background sessions in disposal and leaves borrowed sessions with their owner', async () => {
    const { workspace, a, hosts } = setup();
    const transport = { connect: vi.fn(), disconnect: vi.fn() };
    const session = createSession({ transport });
    session.connect();
    workspace.createTerminal({ session });
    await a.close({ session: 'keep' });
    const plan = workspace.planClose('all');
    expect(plan.entries).toHaveLength(4);
    expect(plan.running).toHaveLength(3);
    await workspace.dispose();
    await workspace.dispose();
    expect(transport.disconnect).not.toHaveBeenCalled();
    for (const host of hosts) expect(host.disconnect).toHaveBeenCalledOnce();
    expect(() => workspace.createTerminal()).toThrow();
  });
});
