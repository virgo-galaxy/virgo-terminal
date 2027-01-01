# @virgo-terminal/workspace

Manage terminal sessions, tabs and split panes in TypeScript. The root entry works without the DOM, React or Virgo Design. The optional `/react` entry renders a workspace with [Virgo Terminal](../react) and Virgo Design.

Run `pnpm dev` from the repository root and open [the Workspace demo](http://127.0.0.1:3000/?view=workspace). The initial panes are simulations. Use **Local Shell** in development to explicitly start a PTY. The hosted build only includes simulated workspace sessions.

## React

The React entry requires React and React DOM 18.2+ or 19, `@virgo-terminal/react` 0.1.x, and these Virgo Design peers in the 0.1 series: `ui`, `tokens` and `themes` from 0.1.3, and `icons` from 0.1.4. The package marks these peers optional to keep the TypeScript entry independent.

With `@virgo-design/ui` 0.1.6 or later, each component loads its styles and shared tokens. For UI 0.1.3–0.1.5, import `@virgo-design/tokens/styles.css` before the theme and `@virgo-design/ui/styles.css` after it.

Load the theme and terminal styles once, give the host a height, and set `data-virgo-theme="virgo"` and `data-theme="light"` or `"dark"` on the document element. Use `terminalProps.appearance.theme` to customize the terminal palette independently.

```tsx
import { createRoot } from 'react-dom/client';
import { createWorkspace, type TerminalTransport } from '@virgo-terminal/workspace';
import { TerminalWorkspace } from '@virgo-terminal/workspace/react';
import '@virgo-design/themes/virgo.css';
import '@virgo-terminal/react/styles.css';
import '@virgo-terminal/workspace/styles.css';

function echo(): TerminalTransport {
  let write: (data: string) => void;
  return {
    disconnectEffect: 'ends-session',
    connect(_size, events) {
      write = events.output;
      events.connected({ startConfirmed: true });
      write('Echo ready\r\n');
    },
    send(data) { write(data.replace(/\r/g, '\r\n')); },
    disconnect() {},
  };
}

const workspace = createWorkspace({ createTransport: echo, defaultProfile: 'Echo' });
const first = workspace.createTerminal({ title: 'Development' });
first.split('right', { title: 'Console' });
const root = createRoot(document.getElementById('app')!);
root.render(
  <div style={{ height: '80vh' }}>
    <TerminalWorkspace workspace={workspace} locale="en-US" />
  </div>,
);
```

- Right-click a pane or press Shift+F10 to split, maximize, restore, move or close it. The workspace overflow menu offers the same actions for the active pane. Shift+right-click leaves the browser menu available where supported.
- Drag a divider to resize, double-click it to reset, or focus it and use arrow keys, Home and End. Alt+drag a pane onto a neighbouring edge to move it. Ordinary mouse selection stays with the terminal.
- Double-click a tab to rename it. The status bar shows the active pane, connection, profile and dimensions.
- On narrow screens, use the tab count to switch tabs. Panes stack vertically when the columns no longer fit. Widen the workspace to restore the original split layout.
- Choose **Keep in background** to remove a pane while retaining its session. Open the background menu to attach the same session again.

Use `locale="zh-CN"` or `labels` for workspace text. Match the app's Virgo Design `LocaleProvider` to that locale. Supply `actions` for extra toolbar controls. A `paneMenuComponent` receives the entry, controller and default menu items as children. It can compose those items with Virgo Design `Menu.Item`. A `confirmationComponent` receives the close plan, consequences, allowed choices and callbacks.

For custom layouts use `WorkspaceProvider`, `TerminalTabs`, `TerminalLayout` and `TerminalStatusBar`. Read state with `useWorkspace`, `useWorkspaceState` and `useSessionState`. Keep one layout mounted per workspace. Each session has one renderer that stays mounted across rearrangement, inactive tabs, maximization and backgrounding. This preserves the screen and scrollback, and costs memory per open session.

Unmounting a renderer releases its subscriptions. The application owns the workspace. Call `await workspace.dispose()` when the owner is done and handle a rejected disconnect. Unmounting, page reloads and process restarts do not provide output replay or persistence.

## Sessions and adapters

`createTransport(profile)` must return a fresh adapter per session. Splits inherit the parent's profile unless overridden. Open resources in `connect` so creating a controller is side-effect free. The React layout connects owned sessions after the first visible fit. Headless clients connect explicitly.

```ts
import { createSession, createWorkspace, type TerminalTransport } from '@virgo-terminal/workspace';

export function monitor(transport: TerminalTransport) {
  const session = createSession({ transport });
  const workspace = createWorkspace();
  const pane = workspace.createTerminal({ session, title: 'Build log' });
  const off = session.onOutput(chunk => console.log(chunk));
  session.connect({ cols: 120, rows: 32 });

  return async () => {
    off();
    await pane.close();
    await workspace.dispose();
    await session.dispose();
  };
}
```

A session supplied by the caller is borrowed. The caller controls connection and disposal. Without a factory, the UI hides new-terminal and split controls. For read-only logs, omit `send`. Hosts can resume streams using their own event cursor on reconnect.

| Adapter operation | Contract |
| --- | --- |
| `connect(size, events)` | Bind callbacks before starting I/O. Call `events.connected()` when operations are accepted. Set `startConfirmed: true` only on explicit host confirmation. A resolved promise alone does not imply readiness. |
| `events.output(data)` | Forward a string or a `Uint8Array` directly. Subscribe before connecting. Output is never stored in the React state. |
| `send(data)`, `resize(size)` | Optional. Input is rejected until `canInput` is true. Only the latest valid pending resize is applied when connecting. |
| `events.exited(code?)`, `events.disconnected()`, `events.failed(error)` | Release resources and report the actual outcome. Later callbacks from that attempt are ignored. Explicit reconnection is available after failure or disconnection. |
| `disconnect()` | Cancel pending startup or release the connection. Reject if still live. Declare `disconnectEffect` as `ends-process`, `ends-session`, `detaches` or `unknown` for accurate confirmation text. |
| `terminate()` | Optional explicit process termination. Only implement it if the host supports it. |

Use `session.getSnapshot()`, `session.onStateChange()`, `session.onOutput()` and `session.onExit()` to distinguish connection, input capability and process exit. Subscriptions return cleanup functions. `workspace.subscribe()` observes layout changes. `pane.send()` targets one session, and `pane.clear()` requires a mounted renderer.

## Closing and restoring

`workspace.close(target)` accepts `{ paneId }`, `{ tabId }`, `{ sessionId }` or `'all'`. The last includes background sessions. With no configured policy, running owned sessions yield `needs-decision` before any work is done. Inspect `result.plan.running`, then call `workspace.executeClose(result.plan, { session: 'keep' })` or choose `'disconnect'`. Cancel by discarding the plan. The React UI presents a single dialog for the batch.

A changed selection can invalidate a plan. Refresh the plan before retrying. A `partial` result lists per-session failures and leaves failed panes available. After keeping a session, use `workspace.attach(sessionId)` to get a fresh pane controller. The old controller is invalid. `workspace.movePane(id, { beside, side })` preserves the controller. Omit `beside` to move to a tab edge.
