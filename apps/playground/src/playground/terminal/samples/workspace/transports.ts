import type { TerminalTransport, TransportEvents } from '@virgo-terminal/workspace';

export function localShell(shellId: string): TerminalTransport {
  let socket: WebSocket | undefined;
  return {
    disconnectEffect: 'ends-process',
    connect(size, events) {
      const endpoint = new URL('/local-shell', window.location.href);
      endpoint.protocol = 'ws:';
      const connection = new WebSocket(endpoint);
      socket = connection;
      connection.onopen = () => {
        connection.send(JSON.stringify({ type: 'start', shellId, ...size }));
        // The Vite protocol accepts input after start, without a process-ready acknowledgement.
        events.connected();
      };
      connection.onmessage = event => {
        if (typeof event.data === 'string') events.output(event.data);
      };
      connection.onclose = ({ code, reason }) => {
        if (code === 1000) events.exited();
        else if (code === 1006) events.disconnected();
        else events.failed(new Error(reason || String(code)));
      };
    },
    send(data) {
      socket?.send(JSON.stringify({ type: 'input', data }));
    },
    resize(size) {
      socket?.send(JSON.stringify({ type: 'resize', ...size }));
    },
    disconnect() {
      if (!socket || socket.readyState === WebSocket.CLOSED) return;
      const connection = socket;
      connection.onopen = null;
      connection.onmessage = null;
      return new Promise<void>(resolve => {
        connection.onclose = () => resolve();
        connection.close();
      });
    },
  };
}

// No user text reaches a process. Keep a separate line editor and timer per mock session.
export function mockShell(command = ''): TerminalTransport {
  let events: TransportEvents;
  let input = '';
  let timer: number | undefined;
  let sequence = 0;
  const prompt = '\x1b[36mvirgo\x1b[0m \x1b[34m~\x1b[0m $ ';
  function stop() {
    window.clearInterval(timer);
    timer = undefined;
  }
  function tick() {
    const action = ['GET   /api/sessions', 'POST  /api/events', 'GET   /health'][sequence % 3];
    events.output('\x1b[90m' + String(++sequence).padStart(4, '0') + '\x1b[0m  \x1b[32m200\x1b[0m  ' + action + '\r\n');
  }
  function run(line: string) {
    events.output('\r\n');
    if (line === 'exit') { events.exited(0); return; }
    if (line === 'watch') {
      events.output('Mock requests · Ctrl+C to stop\r\n');
      tick();
      timer = window.setInterval(tick, 1500);
      return;
    }
    if (line === 'help') events.output('help echo watch clear exit\r\n');
    else if (line === 'clear') events.output('\x1b[2J\x1b[H');
    else if (line.startsWith('echo ')) events.output(line.slice(5) + '\r\n');
    else if (line) events.output('Mock shell · type help for commands\r\n');
    events.output(prompt);
  }
  return {
    disconnectEffect: 'ends-session',
    connect(_size, callbacks) {
      events = callbacks;
      events.connected({ startConfirmed: true });
      events.output(prompt + command);
      if (command) run(command);
    },
    send(data) {
      if (data.startsWith('\x1b')) return;
      for (const char of data.replace(/\r\n|\n/g, '\r')) {
        if (char === '\x03') {
          stop();
          input = '';
          events.output('^C\r\n' + prompt);
        } else if (timer !== undefined) continue;
        else if (char === '\r') {
          const line = input.trim();
          input = '';
          run(line);
          if (line === 'exit') return;
        } else if (char === '\x7f' || char === '\b') {
          if (input) {
            input = Array.from(input).slice(0, -1).join('');
            events.output('\b \b');
          }
        } else if (char >= ' ') {
          input += char;
          events.output(char);
        }
      }
    },
    disconnect: stop,
  };
}
