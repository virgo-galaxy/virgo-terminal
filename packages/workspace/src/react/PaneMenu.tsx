import {
  ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, CloseIcon, MaximizeIcon, MoveIcon,
} from '@virgo-design/icons';
import { Menu } from '@virgo-design/ui';
import type { SessionEntry } from '../index.js';
import { useSessionState, useWorkspaceContext, useWorkspaceState } from './provider.js';

// The same commands are available from the pane context menu and the workspace overflow menu.
export function PaneMenu({ entry }: { entry: SessionEntry }) {
  const { workspace, labels, requestClose, PaneMenuComponent } = useWorkspaceContext();
  const { tabs, activeTabId } = useWorkspaceState();
  const { status } = useSessionState(entry.session);
  const tab = tabs.find(t => t.id === activeTabId);
  if (!entry.paneId || !tab || status === 'closing') return null;
  const pane = workspace.getTerminal(entry.paneId);
  const maximized = tab.maximizedPaneId === pane.id;
  const items = (
    <Menu.Group label={entry.title}>
      {workspace.canCreateTerminal && (
        <>
          <Menu.Item icon={<span className="vtw-icon vtw-right" />} onSelect={() => pane.split('right')}>
            {labels.splitRight}
          </Menu.Item>
          <Menu.Item icon={<span className="vtw-icon vtw-down" />} onSelect={() => pane.split('down')}>
            {labels.splitDown}
          </Menu.Item>
        </>
      )}
      {(tab.root.type === 'split' || maximized) && (
        <Menu.Item icon={maximized ? <span className="vtw-icon vtw-restore" /> : <MaximizeIcon />}
          onSelect={maximized ? pane.restore : pane.maximize}>
          {maximized ? labels.restore : labels.maximize}
        </Menu.Item>
      )}
      {tab.root.type === 'split' && !maximized && (
        <Menu.Submenu>
          <Menu.SubmenuTrigger icon={<MoveIcon />}>{labels.move}</Menu.SubmenuTrigger>
          <Menu.SubmenuContent>
            {([['left', ArrowLeftIcon], ['right', ArrowRightIcon], ['up', ArrowUpIcon], ['down', ArrowDownIcon]] as const)
              .map(([side, Icon]) => (
                <Menu.Item key={side} icon={<Icon />} onSelect={() => workspace.movePane(pane.id, { side })}>
                  {labels[side]}
                </Menu.Item>
              ))}
          </Menu.SubmenuContent>
        </Menu.Submenu>
      )}
      <Menu.Item icon={<CloseIcon />} danger onSelect={() => requestClose({ paneId: pane.id })}>
        {labels.closePane}
      </Menu.Item>
    </Menu.Group>
  );
  return PaneMenuComponent
    ? <PaneMenuComponent entry={entry} terminal={pane}>{items}</PaneMenuComponent>
    : items;
}
