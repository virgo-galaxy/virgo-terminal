import { Button, Dialog } from '@virgo-design/ui';
import { CloseIcon } from '@virgo-design/icons';
import {
  createContext, useContext, useState, useSyncExternalStore,
  type ComponentType, type ReactNode,
} from 'react';
import type { CloseOptions, ClosePlan, CloseTarget, SessionEntry, TerminalController, TerminalSession, Workspace } from '../index.js';
import { chinese, english, type WorkspaceLabels } from './labels.js';

export interface ConfirmationProps {
  plan: ClosePlan;
  title: string;
  children: ReactNode;
  onCancel(): void;
  onConfirm(policy: 'keep' | 'disconnect'): void;
  allowKeep: boolean;
}

export interface PaneMenuProps {
  entry: SessionEntry;
  terminal: TerminalController;
  children: ReactNode;
}

export interface WorkspaceProviderProps {
  workspace: Workspace;
  locale?: 'en-US' | 'zh-CN';
  labels?: Partial<WorkspaceLabels>;
  paneMenuComponent?: ComponentType<PaneMenuProps>;
  confirmationComponent?: ComponentType<ConfirmationProps>;
  children: ReactNode;
}

interface ContextValue {
  workspace: Workspace;
  labels: WorkspaceLabels;
  PaneMenuComponent: ComponentType<PaneMenuProps> | undefined;
  requestClose(target: CloseTarget): void;
}

const Context = createContext<ContextValue | null>(null);

export function useWorkspaceContext() {
  const value = useContext(Context);
  if (!value) throw new Error('Missing WorkspaceProvider');
  return value;
}

export function useWorkspace() {
  return useWorkspaceContext().workspace;
}

export function useWorkspaceState() {
  const workspace = useWorkspace();
  return useSyncExternalStore(workspace.subscribe, workspace.getSnapshot, workspace.getSnapshot);
}

export function useSessionState(session: TerminalSession) {
  return useSyncExternalStore(session.onStateChange, session.getSnapshot, session.getSnapshot);
}

function DefaultConfirmation({ title, children, allowKeep, onCancel, onConfirm, plan }: ConfirmationProps) {
  const { labels } = useWorkspaceContext();
  const endsShell = plan.running.every(entry => entry.session.capabilities.disconnectEffect === 'ends-process');
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onCancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay />
        <Dialog.Content size="lg">
          <Dialog.Header><Dialog.Title>{title}</Dialog.Title></Dialog.Header>
          <Dialog.Body>{children}</Dialog.Body>
          <Dialog.Footer>
            <Button variant="outline" onClick={onCancel}>{labels.cancel}</Button>
            {allowKeep && <Button variant="secondary" onClick={() => onConfirm('keep')}>{labels.keep}</Button>}
            <Button onClick={() => onConfirm('disconnect')}>{endsShell ? labels.end : labels.disconnect}</Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function WorkspaceProvider({
  workspace, labels: overrides, locale, children,
  paneMenuComponent: PaneMenuComponent, confirmationComponent: Confirmation = DefaultConfirmation,
}: WorkspaceProviderProps) {
  const labels = { ...(locale === 'zh-CN' ? chinese : english), ...overrides };
  const effects = {
    'ends-process': labels.stops, 'ends-session': labels.endsSession, detaches: labels.safe, unknown: labels.risk,
  };
  const [pending, setPending] = useState<ClosePlan | null>(null);
  const [error, setError] = useState('');

  async function close(plan: ClosePlan, options?: CloseOptions) {
    setPending(null);
    try {
      const result = await workspace.executeClose(plan, options);
      if (result.status === 'needs-decision') setPending(result.plan);
      if (result.status === 'partial') {
        const ids = result.failures.map(failure => failure.sessionId);
        setError(plan.entries.filter(entry => ids.includes(entry.session.id)).map(entry => entry.title).join(', '));
      }
    } catch (reason) {
      setError(String(reason));
    }
  }

  return (
    <Context.Provider value={{ workspace, labels, PaneMenuComponent, requestClose: target => void close(workspace.planClose(target)) }}>
      {children}
      {error && (
        <div className="vtw-error" role="alert">
          {labels.failedClose} · {error}
          <Button size="small" variant="text" iconOnly aria-label={labels.dismiss} onClick={() => setError('')}>
            <CloseIcon />
          </Button>
        </div>
      )}
      {pending && (
        <Confirmation
          plan={pending} title={labels.confirm} onCancel={() => setPending(null)}
          onConfirm={session => void close(pending, { session })}
          allowKeep={pending.running.some(entry => entry.paneId !== null)}
        >
          <ul className="vtw-impact">
            {pending.running.map(({ session, title }) => (
              <li key={session.id}>
                <strong>{title}</strong> · {effects[session.capabilities.disconnectEffect]}
              </li>
            ))}
          </ul>
        </Confirmation>
      )}
    </Context.Provider>
  );
}
