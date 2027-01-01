import { ChevronDownIcon, EditIcon, EllipsisIcon, LayersIcon, TrashIcon } from '@virgo-design/icons';
import { Button, Dialog, Field, Form, Input, Menu, Tabs } from '@virgo-design/ui';
import { useState, type ReactNode } from 'react';
import type { SessionEntry, WorkspaceTab } from '../index.js';
import {
  WorkspaceProvider, useSessionState, useWorkspaceContext, useWorkspaceState, type WorkspaceProviderProps,
} from './provider.js';
import { TerminalLayout, type TerminalLayoutProps } from './TerminalLayout.js';
import { PaneMenu } from './PaneMenu.js';
import { useWorkspaceMenu } from './useWorkspaceMenu.js';

function RenameTab({ tab, dismiss }: { tab: WorkspaceTab; dismiss(): void }) {
  const { workspace, labels } = useWorkspaceContext();
  const [title, setTitle] = useState(tab.title);
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) dismiss(); }}>
      <Dialog.Portal>
        <Dialog.Overlay />
        <Dialog.Content size="sm">
          <Dialog.Header><Dialog.Title>{labels.rename}</Dialog.Title></Dialog.Header>
          <Form onSubmit={event => {
            event.preventDefault();
            if (!title.trim()) return;
            workspace.renameTab(tab.id, title);
            dismiss();
          }}>
            <Dialog.Body>
              <Field required>
                <Field.Label>{labels.rename}</Field.Label>
                <Input value={title} onChange={event => setTitle(event.currentTarget.value)}
                  onFocus={event => event.currentTarget.select()} maxLength={80} />
              </Field>
            </Dialog.Body>
            <Dialog.Footer>
              <Button variant="outline" onClick={dismiss}>{labels.cancel}</Button>
              <Button type="submit" disabled={!title.trim()}>{labels.save}</Button>
            </Dialog.Footer>
          </Form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function BackgroundItem({ entry }: { entry: SessionEntry }) {
  const { workspace, labels } = useWorkspaceContext();
  const { status } = useSessionState(entry.session);
  return (
    <Menu.Item onSelect={() => workspace.attach(entry.session.id)}>
      {labels.attach} · {entry.title} · {labels[status]}
    </Menu.Item>
  );
}

export function TerminalTabs({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  const { workspace, labels, requestClose } = useWorkspaceContext();
  const { tabs, activeTabId, sessions } = useWorkspaceState();
  const [editing, setEditing] = useState<string | null>(null);
  const { trigger: backgroundTrigger, ...backgroundMenu } = useWorkspaceMenu();
  const { trigger: pickerTrigger, ...picker } = useWorkspaceMenu();
  const { trigger: moreTrigger, ...more } = useWorkspaceMenu();
  const selected = tabs.find(tab => tab.id === editing);
  const current = sessions.find(entry => entry.paneId === workspace.getActiveTerminal()?.id);
  const background = sessions.filter(entry => !entry.paneId);
  return (
    <Tabs variant="card" className="vtw-tabs" value={activeTabId ?? 'empty'}
      onValueChange={id => workspace.activateTab(id)}
      {...(workspace.canCreateTerminal && {
        addable: true as const, addLabel: labels.newTab, onAdd: () => workspace.createTerminal(),
      })}>
      <div className="vtw-bar">
        <div className="vtw-list">
          {tabs.length > 1 && activeTabId && (
            <Menu size="small" className="vtw-picker" {...picker}>
              <Menu.Trigger ref={pickerTrigger} aria-label={labels.tabs} variant="text">
                {tabs.length} <ChevronDownIcon size={14} />
              </Menu.Trigger>
              <Menu.Content placement="bottomStart">
                <Menu.RadioGroup aria-label={labels.tabs} value={activeTabId} onValueChange={id => workspace.activateTab(id)}>
                  {tabs.map(tab => <Menu.RadioItem closeOnSelect key={tab.id} value={tab.id}>{tab.title}</Menu.RadioItem>)}
                </Menu.RadioGroup>
              </Menu.Content>
            </Menu>
          )}
          <Tabs.List className="vtw-tab-list" aria-label={labels.tabs}>
            {tabs.map(tab => (
              <Tabs.Tab key={tab.id} value={tab.id} className="vtw-tab" title={tab.title}
                closable closeLabel={labels.closeTab + ' · ' + tab.title}
                icon={<span className="vtw-icon vtw-prompt" />}
                onClick={event => {
                  // A pointer selects the terminal. Arrow-key navigation keeps focus in the tab list.
                  if (event.detail > 0) {
                    event.currentTarget.blur();
                    if (tab.id === activeTabId) workspace.activateTab(tab.id);
                  }
                }}
                onDoubleClick={() => setEditing(tab.id)}
                onClose={() => {
                  // Virgo's editable tabs select a neighbour before notifying onClose.
                  if (tab.id === activeTabId) workspace.activateTab(tab.id);
                  requestClose({ tabId: tab.id });
                }}>
                {tab.title}
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </div>
        {actions}
        {background.length > 0 && (
          <Menu size="small" {...backgroundMenu}>
            <Menu.Trigger ref={backgroundTrigger} aria-label={labels.background} variant="outline">
              <LayersIcon size={16} /> {background.length}
            </Menu.Trigger>
            <Menu.Content placement="bottomEnd">
              {background.map(entry => <BackgroundItem key={entry.session.id} entry={entry} />)}
            </Menu.Content>
          </Menu>
        )}
        <Menu size="small" {...more}>
          <Menu.Trigger ref={moreTrigger} aria-label={labels.more} variant="text"><EllipsisIcon size={18} /></Menu.Trigger>
          <Menu.Content placement="bottomEnd">
            {current && <><PaneMenu entry={current} /><Menu.Separator /></>}
            <Menu.Item icon={<EditIcon />} disabled={!activeTabId} onSelect={() => setEditing(activeTabId)}>
              {labels.rename}
            </Menu.Item>
            <Menu.Item icon={<TrashIcon />} danger disabled={!sessions.length} onSelect={() => requestClose('all')}>
              {labels.closeAll}
            </Menu.Item>
          </Menu.Content>
        </Menu>
      </div>
      {selected && <RenameTab tab={selected} dismiss={() => setEditing(null)} />}
      {tabs.filter(tab => tab.id !== activeTabId).map(tab => <Tabs.Panel key={tab.id} value={tab.id} />)}
      <Tabs.Panel className="vtw-panel" value={activeTabId ?? 'empty'} tabIndex={-1}>{children}</Tabs.Panel>
    </Tabs>
  );
}

function ActiveStatus({ entry }: { entry: SessionEntry }) {
  const { labels } = useWorkspaceContext();
  const { size, status } = useSessionState(entry.session);
  return (
    <>
      <span className="vtw-dot" data-status={status} />
      <span className="vtw-title">{entry.title}</span>
      <span role="status">{labels[status]}</span>
      <span className="vtw-profile">{entry.profile}</span>
      <span>{size.cols} × {size.rows}</span>
    </>
  );
}

export function TerminalStatusBar() {
  const { labels } = useWorkspaceContext();
  const { tabs, activeTabId, sessions } = useWorkspaceState();
  const id = tabs.find(tab => tab.id === activeTabId)?.activePaneId;
  const entry = sessions.find(item => item.paneId === id);
  return (
    <div className="vtw-status">
      {entry && <ActiveStatus entry={entry} />}
      <span className="vtw-total">{labels.sessions} · {sessions.length}</span>
    </div>
  );
}

export interface TerminalWorkspaceProps extends Omit<WorkspaceProviderProps, 'children'>, TerminalLayoutProps {
  actions?: ReactNode;
  className?: string;
}

export function TerminalWorkspace({ actions, terminalProps, className, ...provider }: TerminalWorkspaceProps) {
  return (
    <WorkspaceProvider {...provider}>
      <div className={['vtw-root', className].filter(Boolean).join(' ')}>
        <TerminalTabs actions={actions}>
          <TerminalLayout terminalProps={terminalProps} />
        </TerminalTabs>
        <TerminalStatusBar />
      </div>
    </WorkspaceProvider>
  );
}
