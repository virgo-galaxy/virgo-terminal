import { useEffect, useRef, useState } from 'react';
import { MonitorIcon } from '@virgo-design/icons';
import { Button, PortalProvider } from '@virgo-design/ui';
import { createWorkspace } from '@virgo-terminal/workspace';
import { TerminalWorkspace } from '@virgo-terminal/workspace/react';
import '@virgo-terminal/workspace/styles.css';
import { usePlaygroundLocale } from '@/i18n/PlaygroundLocale';
import type { DemoTerminalProps } from '../../types';
import { localShell, mockShell } from './transports';

function portalContainer() {
  const fullscreen = document.fullscreenElement;
  return { current: fullscreen instanceof HTMLElement ? fullscreen : document.body };
}

function demoWorkspace() {
  const examples = ['help', 'watch', 'echo Ready'];
  const workspace = createWorkspace({
    defaultProfile: 'Mock',
    createTransport(profile) {
      if (import.meta.env.DEV && profile.startsWith('Local · ')) return localShell(profile.slice(8));
      return mockShell(examples.shift());
    },
  });
  const first = workspace.createTerminal({ title: 'Workspace' });
  if (window.innerWidth >= 670) {
    const right = first.split('right', { title: 'Requests' });
    right.split('down', { title: 'Console' });
    first.focus();
  }
  examples.length = 0;
  return workspace;
}

export default function WorkspaceDemo({ options, visible, shellId }: {
  options: DemoTerminalProps;
  visible: boolean;
  shellId: string;
}) {
  const { locale, t } = usePlaygroundLocale();
  const [workspace] = useState(demoWorkspace);
  const [portal, setPortal] = useState(portalContainer);
  const mounted = useRef(false);

  // Virgo only handles outside clicks inside the portal container.
  useEffect(() => {
    const update = () => setPortal(portalContainer());
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // StrictMode immediately replays the effect on the same workspace.
      queueMicrotask(() => {
        if (!mounted.current) void workspace.dispose();
      });
    };
  }, [workspace]);

  useEffect(() => {
    if (visible) workspace.getActiveTerminal()?.focus();
  }, [visible, workspace]);

  return (
    <div hidden={!visible} style={{ height: '100%' }}>
      <PortalProvider containerRef={portal}>
        <TerminalWorkspace
          workspace={workspace}
          locale={locale}
          terminalProps={{ ...options, appearance: { ...options.appearance, cursorBlink: true } }}
          actions={import.meta.env.DEV && (
            <Button size="small" variant="outline" leadingIcon={<MonitorIcon />}
              onClick={() => workspace.createTerminal({ title: 'Local Shell', profile: 'Local · ' + shellId })}>
              {t('toolbar.shell')}
            </Button>
          )}
        />
      </PortalProvider>
    </div>
  );
}
