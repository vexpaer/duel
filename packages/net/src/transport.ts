export interface ITransport {
  isOpen(): boolean;
  sendReliable(data: Uint8Array): void;
  sendUnreliable(data: Uint8Array): void;
  onMessage(handler: (data: Uint8Array) => void): () => void;
  onClose(handler: () => void): () => void;
  close(): void;
}

class InMemoryTransport implements ITransport {
  private peer: InMemoryTransport | null = null;
  private open = true;
  private latencyMs: number;
  private msgHandlers = new Set<(data: Uint8Array) => void>();
  private closeHandlers = new Set<() => void>();

  constructor(latencyMs = 0) {
    this.latencyMs = latencyMs;
  }

  _bindPeer(peer: InMemoryTransport): void {
    this.peer = peer;
  }

  isOpen(): boolean {
    return this.open;
  }

  sendReliable(data: Uint8Array): void {
    this.deliver(data);
  }

  sendUnreliable(data: Uint8Array): void {
    this.deliver(data);
  }

  private deliver(data: Uint8Array): void {
    if (!this.open || !this.peer || !this.peer.open) return;
    const copy = new Uint8Array(data);
    const target = this.peer;
    if (this.latencyMs <= 0) {
      queueMicrotask(() => target._receive(copy));
    } else {
      setTimeout(() => target._receive(copy), this.latencyMs);
    }
  }

  _receive(data: Uint8Array): void {
    if (!this.open) return;
    for (const h of this.msgHandlers) h(data);
  }

  onMessage(handler: (data: Uint8Array) => void): () => void {
    this.msgHandlers.add(handler);
    return () => this.msgHandlers.delete(handler);
  }

  onClose(handler: () => void): () => void {
    this.closeHandlers.add(handler);
    return () => this.closeHandlers.delete(handler);
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    for (const h of this.closeHandlers) h();
    if (this.peer && this.peer.open) {
      this.peer.close();
    }
  }
}

export function createLoopbackTransportPair(oneWayLatencyMs = 0): [ITransport, ITransport] {
  const a = new InMemoryTransport(oneWayLatencyMs);
  const b = new InMemoryTransport(oneWayLatencyMs);
  a._bindPeer(b);
  b._bindPeer(a);
  return [a, b];
}

export class WebSocketTransport implements ITransport {
  private ws: WebSocket;
  private msgHandlers = new Set<(data: Uint8Array) => void>();
  private closeHandlers = new Set<() => void>();

  constructor(ws: WebSocket) {
    this.ws = ws;
    if ('binaryType' in ws) {
      try {
        ws.binaryType = 'arraybuffer';
      } catch {
        // Ignore on Worker-side WebSockets where binaryType isn't assignable
      }
    }
    ws.addEventListener('message', (ev: MessageEvent) => {
      if (ev.data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(ev.data);
        for (const h of this.msgHandlers) h(bytes);
      } else if (ArrayBuffer.isView(ev.data)) {
        const bytes = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
        for (const h of this.msgHandlers) h(bytes);
      }
    });
    ws.addEventListener('close', () => {
      for (const h of this.closeHandlers) h();
    });
  }

  isOpen(): boolean {
    return this.ws.readyState === 1;
  }

  sendReliable(data: Uint8Array): void {
    if (this.isOpen()) this.ws.send(data);
  }

  sendUnreliable(data: Uint8Array): void {
    if (this.isOpen()) this.ws.send(data);
  }

  onMessage(handler: (data: Uint8Array) => void): () => void {
    this.msgHandlers.add(handler);
    return () => this.msgHandlers.delete(handler);
  }

  onClose(handler: () => void): () => void {
    this.closeHandlers.add(handler);
    return () => this.closeHandlers.delete(handler);
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}
