import { createSession, type TerminalSession, type TerminalTransport } from '../core/session.js';
import { editTree, paneIds, splitTree, withoutPane, type Direction, type LayoutNode, type WorkspaceTab } from './layout.js';

export interface TerminalOptions {
  title?: string;
  profile?: string;
  /** A caller-supplied session is borrowed. Its owner controls connection and disposal. */
  session?: TerminalSession;
}

export interface WorkspaceOptions {
  createTransport?: (profile: string) => TerminalTransport;
  defaultProfile?: string;
  closePolicy?: 'keep' | 'disconnect';
}

export interface SessionEntry {
  readonly session: TerminalSession;
  readonly owned: boolean;
  readonly profile: string;
  readonly title: string;
  readonly paneId: string | null;
}

export interface WorkspaceState {
  readonly tabs: readonly WorkspaceTab[];
  readonly activeTabId: string | null;
  readonly sessions: readonly SessionEntry[];
  readonly focusRevision: number;
}

export type CloseTarget =
  | { paneId: string }
  | { tabId: string }
  | { sessionId: string }
  | 'all';

export interface ClosePlan {
  readonly entries: readonly SessionEntry[];
  readonly running: readonly SessionEntry[];
}

export interface CloseOptions {
  session?: 'keep' | 'disconnect';
}

export type CloseResult =
  | { status: 'needs-decision'; plan: ClosePlan }
  | { status: 'complete' | 'partial'; failures: { sessionId: string; error: unknown }[] };

export interface TerminalController {
  readonly id: string;
  readonly session: TerminalSession;
  split(direction: Direction, options?: TerminalOptions): TerminalController;
  focus(): void;
  clear(): void;
  send(data: string): void;
  maximize(): void;
  restore(): void;
  rename(title: string): void;
  close(options?: CloseOptions): Promise<CloseResult>;
}

function required<T>(value: T | undefined, kind: string): T {
  if (!value) throw new Error(kind + ' is no longer available');
  return value;
}

function isRunning({ session, owned }: SessionEntry) {
  return owned && ['connecting', 'connected', 'closing'].includes(session.getSnapshot().status);
}

type Placement = { beside: string; side: Direction };

const mountedScreens = new WeakSet<TerminalSession>();

export class Workspace {
  private serial = 0;
  private created = 0;
  private state: WorkspaceState = { tabs: [], activeTabId: null, sessions: [], focusRevision: 0 };
  private readonly listeners = new Set<() => void>();
  private readonly controllers = new Map<string, TerminalController>();
  private readonly views = new Map<string, { clear(): void }>();
  private readonly closing = new Set<string>();
  private disposing = false;
  private disposed = false;

  constructor(private readonly options: WorkspaceOptions = {}) {}

  get canCreateTerminal() {
    return !!this.options.createTransport && !this.disposing && !this.disposed;
  }

  getSnapshot = () => this.state;

  subscribe = (listener: () => void) => {
    if (!this.disposed) this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(changes: Partial<WorkspaceState>, focus = false) {
    this.state = { ...this.state, ...changes, focusRevision: this.state.focusRevision + Number(focus) };
    for (const listener of [...this.listeners]) listener();
  }

  private tabFor(paneId: string) {
    return required(this.state.tabs.find(tab => paneIds(tab.root).includes(paneId)), 'Pane');
  }

  private replaceTab(tab: WorkspaceTab, activate = false) {
    this.update({
      tabs: this.state.tabs.map(t => t.id === tab.id ? tab : t),
      activeTabId: activate ? tab.id : this.state.activeTabId,
    }, activate);
  }

  private checkAvailable(sessionId?: string) {
    if (this.disposed || this.disposing) throw new Error('Workspace is closed');
    if (sessionId && this.closing.has(sessionId)) throw new Error('Session is closing');
  }

  getActiveTerminal() {
    const tab = this.state.tabs.find(tab => tab.id === this.state.activeTabId);
    return tab && this.controllers.get(tab.activePaneId);
  }

  getTerminal(paneId: string) {
    return required(this.controllers.get(paneId), 'Pane');
  }

  /** Renderer bridge. Limit each session to a single screen. */
  bindView(session: TerminalSession, view: { clear(): void }) {
    if (mountedScreens.has(session)) throw new Error('Session already has a view');
    mountedScreens.add(session);
    this.views.set(session.id, view);
    return () => {
      if (this.views.get(session.id) !== view) return;
      this.views.delete(session.id);
      mountedScreens.delete(session);
    };
  }

  createTerminal(options: TerminalOptions = {}, placement?: Placement): TerminalController {
    this.checkAvailable();
    const parent = placement && this.state.sessions.find(entry => entry.paneId === placement.beside);
    if (placement) this.tabFor(placement.beside);
    const profile = options.profile ?? parent?.profile ?? this.options.defaultProfile ?? 'default';
    const session = options.session ?? createSession({
      transport: required(this.options.createTransport, 'Transport factory')(profile),
    });
    if (this.state.sessions.some(entry => entry.session === session)) throw new Error('Session already registered');
    if (session.getSnapshot().status === 'disposed') throw new Error('Session is disposed');
    this.created++;
    return this.place({
      session, profile, owned: !options.session, paneId: null,
      title: options.title?.trim() || 'Terminal ' + this.created,
    }, placement);
  }

  attach(sessionId: string, placement?: Placement) {
    this.checkAvailable(sessionId);
    const entry = required(this.state.sessions.find(item => item.session.id === sessionId), 'Session');
    if (entry.paneId) throw new Error('Session already attached');
    return this.place(entry, placement);
  }

  private place(entry: SessionEntry, placement?: Placement): TerminalController {
    const parent = placement && this.tabFor(placement.beside);
    const id = 'pane-' + ++this.serial;
    const pane: LayoutNode = { type: 'pane', id };
    const session = entry.session;
    const activeTabId = parent?.id ?? 'tab-' + this.serial;
    const tab: WorkspaceTab = {
      id: activeTabId, title: parent?.title ?? entry.title, activePaneId: id, maximizedPaneId: null,
      root: parent && placement ? splitTree(parent.root, placement.beside, pane, 'split-' + this.serial, placement.side) : pane,
    };
    const item = { ...entry, paneId: id };
    const exists = () => {
      this.checkAvailable(session.id);
      return this.tabFor(id);
    };
    const controller: TerminalController = {
      id, session,
      split: (side, options) => {
        exists();
        return this.createTerminal(options, { beside: id, side });
      },
      focus: () => {
        // Tab navigation remains available while async disconnects settle.
        const current = this.tabFor(id);
        this.replaceTab({ ...current, activePaneId: id, maximizedPaneId: current.maximizedPaneId && id }, true);
      },
      clear: () => {
        exists();
        required(this.views.get(session.id), 'Terminal view').clear();
      },
      send: data => { exists(); session.sendInput(data); },
      maximize: () => this.replaceTab({ ...exists(), activePaneId: id, maximizedPaneId: id }, true),
      restore: () => this.replaceTab({ ...exists(), activePaneId: id, maximizedPaneId: null }, true),
      rename: title => {
        exists();
        if (title.trim()) this.update({
          sessions: this.state.sessions.map(s => s.paneId === id ? { ...s, title: title.trim() } : s),
        });
      },
      close: options => this.close({ paneId: id }, options),
    };
    this.controllers.set(id, controller);
    const { tabs, sessions } = this.state;
    this.update({
      activeTabId,
      tabs: parent ? tabs.map(t => t === parent ? tab : t) : [...tabs, tab],
      sessions: sessions.includes(entry) ? sessions.map(s => s === entry ? item : s) : [...sessions, item],
    }, true);
    return controller;
  }

  activateTab(id: string) {
    const tab = required(this.state.tabs.find(t => t.id === id), 'Tab');
    this.getTerminal(tab.activePaneId).focus();
  }

  renameTab(id: string, title: string) {
    const tab = required(this.state.tabs.find(t => t.id === id), 'Tab');
    if (title.trim()) this.replaceTab({ ...tab, title: title.trim() });
  }

  /** Move beside a specific pane, or to the edge of the current tab if beside is omitted. */
  movePane(id: string, { beside, side }: { beside?: string; side: Direction }) {
    if (id === beside) throw new Error('Cannot split a pane beside itself');
    this.checkAvailable(this.getTerminal(id).session.id);
    if (beside) this.checkAvailable(this.getTerminal(beside).session.id);
    const source = this.tabFor(id);
    const destination = beside ? this.tabFor(beside) : source;
    const reduced = withoutPane(source, id);
    if (!reduced && destination === source) return;
    const tabs = this.state.tabs.flatMap(tab => {
      const current = tab === source ? reduced : tab;
      if (!current) return [];
      if (current.id !== destination.id) return [current];
      return [{
        ...current, activePaneId: id, maximizedPaneId: null,
        root: splitTree(current.root, beside ?? current.root.id, { id, type: 'pane' }, 'split-' + ++this.serial, side),
      }];
    });
    this.update({ tabs, activeTabId: destination.id }, true);
  }

  resizeSplit(id: string, ratio: number) {
    if (!Number.isFinite(ratio)) return;
    for (const tab of this.state.tabs) {
      const root = editTree(tab.root, id, node => node.type === 'split'
        ? { ...node, ratio: Math.max(0.05, Math.min(0.95, ratio)) } : node);
      if (root && root !== tab.root) {
        this.replaceTab({ ...tab, root });
        return;
      }
    }
  }

  planClose(target: CloseTarget): ClosePlan {
    const { sessions, tabs } = this.state;
    let entries: readonly SessionEntry[];
    if (target === 'all') entries = sessions;
    else if ('tabId' in target) {
      const ids = paneIds(required(tabs.find(t => t.id === target.tabId), 'Tab').root);
      entries = sessions.filter(item => item.paneId && ids.includes(item.paneId));
    } else {
      entries = sessions.filter(s => 'paneId' in target ? s.paneId === target.paneId : s.session.id === target.sessionId);
      required(entries[0], 'Terminal');
    }
    return { entries, running: entries.filter(isRunning) };
  }

  async close(target: CloseTarget, options?: CloseOptions) {
    return this.executeClose(this.planClose(target), options);
  }

  /** Execute only the sessions included in the reviewed plan. Re-check before changing anything. */
  async executeClose(plan: ClosePlan, options: CloseOptions = {}): Promise<CloseResult> {
    const policy = options.session ?? this.options.closePolicy;
    for (const entry of plan.entries) {
      if (!this.state.sessions.includes(entry) || this.closing.has(entry.session.id)) {
        throw new Error('Close selection has changed');
      }
    }
    const running = plan.entries.filter(isRunning);
    if (running.some(entry => !plan.running.includes(entry)) || (running.length && !policy)) {
      return { status: 'needs-decision', plan: { entries: plan.entries, running } };
    }
    for (const entry of plan.entries) this.closing.add(entry.session.id);
    const failures: { sessionId: string; error: unknown }[] = [];
    await Promise.all(plan.entries.map(async entry => {
      const sessionId = entry.session.id;
      try {
        const keep = policy === 'keep' && running.includes(entry);
        if (entry.owned && !keep) await entry.session.dispose();
        this.remove(entry, keep);
      } catch (error) {
        failures.push({ sessionId, error });
      } finally {
        this.closing.delete(sessionId);
      }
    }));
    return { status: failures.length ? 'partial' : 'complete', failures };
  }

  private remove(entry: SessionEntry, keep: boolean) {
    const { paneId: id, session } = entry;
    const { tabs, sessions, activeTabId } = this.state;
    const remaining = sessions.filter(s => s.session !== session);
    if (keep) remaining.push({ ...entry, paneId: null });
    if (!id) {
      this.update({ sessions: remaining });
      return;
    }
    this.controllers.delete(id);
    const tab = this.tabFor(id);
    const replacement = withoutPane(tab, id);
    const next = replacement ? tabs.map(t => t === tab ? replacement : t) : tabs.filter(t => t !== tab);
    const fallback = next[Math.min(tabs.indexOf(tab), next.length - 1)];
    this.update({
      tabs: next, sessions: remaining,
      activeTabId: tab.id === activeTabId ? replacement?.id ?? fallback?.id ?? null : activeTabId,
    }, tab.id === activeTabId && tab.activePaneId === id);
  }

  async dispose() {
    if (this.disposed) return;
    if (this.disposing || this.closing.size) throw new Error('Close already in progress');
    this.disposing = true;
    try {
      const result = await this.close('all', { session: 'disconnect' });
      if (result.status !== 'complete') throw new Error('Could not release every session');
      this.disposed = true;
      this.listeners.clear();
    } finally {
      this.disposing = false;
    }
  }
}

export function createWorkspace(options?: WorkspaceOptions) {
  return new Workspace(options);
}
