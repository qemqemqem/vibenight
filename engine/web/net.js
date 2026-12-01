// Shared WebSocket client with auto-reconnect.
export function connect({ hello, onMessage, onStatus }) {
  let ws = null;
  let delay = 500;
  const open = () => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => {
      delay = 500;
      onStatus?.(true);
      ws.send(JSON.stringify(hello()));
    };
    ws.onmessage = ev => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      onMessage(m);
    };
    ws.onclose = () => {
      onStatus?.(false);
      setTimeout(open, delay);
      delay = Math.min(5000, delay * 1.7);
    };
  };
  open();
  return {
    send(msg) { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); },
  };
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
