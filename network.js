/**
 * Network adapter layer.
 * Out of the box: uses BroadcastChannel (+ localStorage event fallback) so two
 * browser tabs can join the same 4-character room code with live scoreboard sync.
 *
 * V2 upgrade path: pass a real WebSocket URL to `connectWebSocket(url)` or swap
 * this class with a Firebase Realtime Database adapter without touching app.js.
 */
export class NetworkClient {
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.roomCode = null;
    this.channel = null;
    this.ws = null;
    this.transport = 'local'; // 'local' | 'ws'
    this.storageKey = null;

    this.handleStorage = (event) => {
      if (!this.storageKey || event.key !== this.storageKey || !event.newValue) return;
      try {
        const msg = JSON.parse(event.newValue);
        this.onMessage(msg);
      } catch {
        // Ignore malformed event
      }
    };
  }

  joinRoom(roomCode, player) {
    this.leaveRoom();
    this.roomCode = roomCode.toUpperCase();
    this.storageKey = `laser_tag_room_${this.roomCode}`;

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.transport = 'ws';
      this.send({ type: 'join', roomCode: this.roomCode, player });
      return;
    }

    this.transport = 'local';
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`laser-tag-${this.roomCode}`);
      this.channel.onmessage = (event) => {
        if (event && event.data) {
          this.onMessage(event.data);
        }
      };
    }
    window.addEventListener('storage', this.handleStorage);

    this.send({ type: 'join', roomCode: this.roomCode, player });
  }

  /**
   * Optional V2 hook for real cross-device multiplayer WebSocket server.
   */
  connectWebSocket(url) {
    return new Promise((resolve, reject) => {
      try {
        const socket = new WebSocket(url);
        socket.onopen = () => {
          this.ws = socket;
          this.transport = 'ws';
          resolve(true);
        };
        socket.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            this.onMessage(msg);
          } catch {
            // Ignore malformed message
          }
        };
        socket.onerror = () => reject(new Error('WebSocket connection failed'));
        socket.onclose = () => {
          this.ws = null;
          this.transport = 'local';
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  send(payload) {
    if (!this.roomCode) return;
    const envelope = {
      ...payload,
      roomCode: this.roomCode,
      sentAt: Date.now()
    };

    if (this.transport === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(envelope));
      return;
    }

    if (this.channel) {
      this.channel.postMessage(envelope);
    }

    try {
      if (this.storageKey) {
        localStorage.setItem(this.storageKey, JSON.stringify(envelope));
      }
    } catch {
      // Ignore quota errors in private browsing
    }
  }

  broadcastScore(player) {
    this.send({ type: 'score', player });
  }

  broadcastHit(attacker, targetId) {
    this.send({ type: 'hit', attacker, targetId });
  }

  leaveRoom() {
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
    window.removeEventListener('storage', this.handleStorage);
    this.roomCode = null;
    this.storageKey = null;
  }
}
