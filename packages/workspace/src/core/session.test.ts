import { describe, expect, it, vi } from 'vitest';
import { createSession, type TerminalSize, type TransportEvents } from '../index.js';

function fixture() {
  const connect = vi.fn<(_size: TerminalSize, events: TransportEvents) => void>();
  const transport = { connect, send: vi.fn(), resize: vi.fn(), disconnect: vi.fn() };
  const session = createSession({ transport });
  const events = () => connect.mock.lastCall![1];
  return { session, transport, events };
}

describe('TerminalSession', () => {
  it('rejects early input and sends only the last valid resize before accepting input', () => {
    const { session, transport, events } = fixture();
    session.connect();
    expect(() => session.sendInput('early')).toThrow();
    session.resize({ cols: 100, rows: 22 });
    session.resize({ cols: 112, rows: 40 });
    session.resize({ cols: 0, rows: 0 });
    expect(transport.resize).not.toHaveBeenCalled();
    events().connected();
    session.resize({ cols: 112, rows: 40 });
    expect(transport.resize).toHaveBeenCalledExactlyOnceWith({ cols: 112, rows: 40 });
    expect(session.getSnapshot()).toMatchObject({ canInput: true, startConfirmed: false });
    session.sendInput('now');
    expect(transport.send).toHaveBeenCalledExactlyOnceWith('now');
  });

  it('keeps a read-only stream connected without accepting input', () => {
    const session = createSession({
      transport: { connect: (_, events) => events.connected(), disconnect() {} },
    });
    session.connect();
    expect(session.getSnapshot()).toMatchObject({ status: 'connected', canInput: false });
    expect(() => session.sendInput('ignored')).toThrow();
    expect(() => session.terminate()).toThrow();
  });

  it('ignores late output and exit, preserves bytes, and separates disconnect from exit', async () => {
    const { session, events } = fixture();
    const output = vi.fn();
    const off = session.onOutput(output);
    const exit = vi.fn();
    session.onExit(exit);
    session.connect();
    const old = events();
    await session.disconnect();
    session.connect();
    old.connected();
    old.output('stale');
    old.exited(1);
    expect(session.getSnapshot().status).toBe('connecting');
    events().connected({ startConfirmed: true });
    expect(session.getSnapshot().startConfirmed).toBe(true);
    const bytes = new Uint8Array([0, 65]);
    events().output(bytes);
    off();
    events().output('unsubscribed');
    expect(output).toHaveBeenCalledExactlyOnceWith(bytes);
    events().exited();
    events().disconnected();
    expect(exit).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(session.getSnapshot().status).toBe('exited');
    expect(() => session.connect()).toThrow();
  });

  it('reports a synchronous failure and allows an explicit retry', async () => {
    const { session, transport, events } = fixture();
    transport.connect.mockImplementationOnce(() => { throw new Error('offline'); });
    session.connect();
    expect(session.getSnapshot().status).toBe('failed');
    session.connect();
    events().connected();
    const done = session.dispose();
    expect(() => session.sendInput('late')).toThrow();
    await Promise.all([done, session.dispose()]);
    expect(transport.disconnect).toHaveBeenCalledOnce();
    expect(session.getSnapshot().status).toBe('disposed');
    expect(() => session.connect()).toThrow();
  });

  it('uses the explicit termination capability', async () => {
    const { transport, events } = fixture();
    const terminate = vi.fn(() => events().exited(2));
    const session = createSession({ transport: { ...transport, terminate } });
    session.connect();
    events().connected();
    await session.terminate();
    expect(terminate).toHaveBeenCalledOnce();
    expect(transport.disconnect).not.toHaveBeenCalled();
    expect(session.getSnapshot()).toMatchObject({ status: 'exited', exitCode: 2 });
  });

  it('resumes a connection that became ready during a rejected close', async () => {
    const { session, transport, events } = fixture();
    transport.disconnect.mockRejectedValueOnce(new Error('still connected'));
    session.connect();
    const close = session.disconnect();
    events().connected({ startConfirmed: true });
    expect(session.getSnapshot().canInput).toBe(false);
    await expect(close).rejects.toThrow('still connected');
    expect(session.getSnapshot()).toMatchObject({ status: 'connected', startConfirmed: true, canInput: true });
  });

  it('surfaces an asynchronous connection failure without claiming a process exit', async () => {
    const error = new Error('backend unavailable');
    const session = createSession({ transport: { connect: async () => { throw error; }, disconnect() {} } });
    session.connect();
    await Promise.resolve();
    expect(session.getSnapshot()).toMatchObject({ status: 'failed', error, canInput: false });
  });
});
