export interface TerminalSize {
  readonly cols: number;
  readonly rows: number;
}

export type TerminalOutput = string | Uint8Array;
export type SessionStatus = 'idle' | 'connecting' | 'connected' | 'closing' | 'disconnected' | 'exited' | 'failed' | 'disposed';

export interface SessionState {
  readonly status: SessionStatus;
  readonly canInput: boolean;
  readonly startConfirmed: boolean;
  readonly size: TerminalSize;
  readonly exitCode?: number;
  readonly error?: unknown;
}

export interface TransportEvents {
  /** The adapter can now accept its supported operations. */
  connected(options?: { startConfirmed?: boolean }): void;
  output(data: TerminalOutput): void;
  /** Final notifications. The adapter must release its resources before reporting one. */
  exited(code?: number): void;
  disconnected(): void;
  failed(error: unknown): void;
}

export interface TerminalTransport {
  readonly disconnectEffect?: 'ends-process' | 'ends-session' | 'detaches' | 'unknown';
  /** Register callbacks synchronously. Async adapters report readiness or failure through events. */
  connect(size: TerminalSize, events: TransportEvents): void | Promise<void>;
  send?(data: string): void;
  resize?(size: TerminalSize): void;
  /** Also cancels an in-progress connection. Reject if the connection remains live. */
  disconnect(): void | Promise<void>;
  /** Only expose when the host can end the process and release the connection. */
  terminate?(): void | Promise<void>;
}

export interface SessionOptions {
  transport: TerminalTransport;
  size?: TerminalSize;
}

function valid({ cols, rows }: TerminalSize) {
  return Number.isSafeInteger(cols) && cols >= 2 && Number.isSafeInteger(rows) && rows > 0;
}

let sessionNumber = 0;

export class TerminalSession {
  readonly id = 'session-' + ++sessionNumber;
  readonly capabilities;
  private readonly transport: TerminalTransport;
  private state: SessionState;
  private generation = 0;
  private readonly listeners = new Set<(state: SessionState) => void>();
  private readonly outputs = new Set<(data: TerminalOutput) => void>();
  private closing: Promise<void> | undefined;
  private resumeConnection: (() => void) | undefined;
  private disposing = false;

  constructor({ transport, size = { cols: 80, rows: 24 } }: SessionOptions) {
    if (!valid(size)) throw new RangeError('Invalid terminal size');
    this.transport = transport;
    this.capabilities = Object.freeze({
      input: !!transport.send,
      resize: !!transport.resize,
      terminate: !!transport.terminate,
      disconnectEffect: transport.disconnectEffect ?? 'unknown',
    });
    this.state = { status: 'idle', canInput: false, startConfirmed: false, size: { ...size } };
  }

  getSnapshot = () => this.state;

  onStateChange = (listener: (state: SessionState) => void) => {
    if (this.state.status !== 'disposed') this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  onOutput(listener: (data: TerminalOutput) => void) {
    if (this.state.status !== 'disposed') this.outputs.add(listener);
    return () => { this.outputs.delete(listener); };
  }

  onExit(listener: (code: number | undefined) => void) {
    return this.onStateChange(state => {
      if (state.status === 'exited') listener(state.exitCode);
    });
  }

  private update(state: SessionState) {
    this.state = state;
    for (const listener of [...this.listeners]) listener(state);
  }

  private finish(status: 'exited' | 'failed' | 'disconnected' | 'disposed', details: Partial<SessionState> = {}) {
    this.generation++;
    this.update({ status, size: this.state.size, canInput: false, startConfirmed: false, ...details });
  }

  connect(size = this.state.size) {
    if (this.disposing || this.closing || !['idle', 'disconnected', 'failed'].includes(this.state.status)) {
      throw new Error('Session cannot connect from ' + this.state.status);
    }
    if (!valid(size)) throw new RangeError('Invalid terminal size');
    const attempt = ++this.generation;
    const current = () => this.generation === attempt;
    const initial = { ...size };
    this.update({ status: 'connecting', canInput: false, startConfirmed: false, size: initial });
    if (!current() || this.closing) return;
    const connected: TransportEvents['connected'] = options => {
      if (!current()) return;
      if (this.state.status === 'closing') {
        // If cancelling the connection fails, do not lose a concurrent ready notification.
        this.resumeConnection = () => connected(options);
        return;
      }
      if (this.state.status !== 'connecting') return;
      const latest = this.state.size;
      if (initial.cols !== latest.cols || initial.rows !== latest.rows) this.transport.resize?.(latest);
      if (current() && this.state.status === 'connecting') this.update({
        status: 'connected', size: latest, canInput: this.capabilities.input,
        startConfirmed: options?.startConfirmed ?? false,
      });
    };
    const failed = (error: unknown) => { if (current()) this.finish('failed', { error }); };
    try {
      const result = this.transport.connect(initial, {
        connected,
        output: data => {
          if (current()) for (const listener of [...this.outputs]) listener(data);
        },
        exited: code => {
          if (current()) this.finish('exited', code === undefined ? {} : { exitCode: code });
        },
        disconnected: () => { if (current()) this.finish('disconnected'); },
        failed,
      });
      result?.catch(failed);
    } catch (error) {
      failed(error);
    }
  }

  sendInput(data: string) {
    if (!this.state.canInput || !this.transport.send) throw new Error('Session does not accept input');
    this.transport.send(data);
  }

  resize(size: TerminalSize) {
    const { status, size: previous } = this.state;
    if (!valid(size) || (previous.cols === size.cols && previous.rows === size.rows)) return;
    if (status !== 'idle' && status !== 'connecting' && status !== 'connected') return;
    const next = { ...size };
    if (status === 'connected') this.transport.resize?.(next);
    this.update({ ...this.state, size: next });
  }

  private stop(action: () => void | Promise<void>) {
    if (this.closing) return this.closing;
    const previous = this.state;
    if (previous.status !== 'connecting' && previous.status !== 'connected') return Promise.resolve();
    const attempt = this.generation;
    this.closing = Promise.resolve().then(() => {
      if (attempt === this.generation) return action();
    }).then(() => {
      if (attempt === this.generation) this.finish('disconnected');
    }, error => {
      if (attempt === this.generation) {
        this.update(previous);
        this.resumeConnection?.();
      }
      throw error;
    }).finally(() => {
      this.closing = undefined;
      this.resumeConnection = undefined;
    });
    this.update({ ...previous, status: 'closing', canInput: false });
    return this.closing;
  }

  disconnect() {
    return this.stop(() => this.transport.disconnect());
  }

  terminate() {
    if (!this.transport.terminate) throw new Error('Transport cannot terminate a process');
    if (this.closing) throw new Error('Session is already closing');
    return this.stop(() => this.transport.terminate!());
  }

  async dispose() {
    this.disposing = true;
    try {
      await this.disconnect();
    } finally {
      this.disposing = false;
    }
    if (this.getSnapshot().status === 'disposed') return;
    this.finish('disposed');
    this.listeners.clear();
    this.outputs.clear();
  }
}

export function createSession(options: SessionOptions) {
  return new TerminalSession(options);
}
