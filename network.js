/**
 * Phase 2 Real-Time Cross-Device Multiplayer Network Layer.
 *
 * Uses PeerJS (WebRTC DataChannel via free public signaling) so friends on
 * DIFFERENT PHONES (Android Chrome / iOS Safari) can join the same 4-char room
 * code directly from GitHub Pages / Cloudflare Pages with ZERO backend to host!
 *
 * Also mirrors messages over BroadcastChannel so testing two tabs on the same
 * device works instantaneously even offline.
 */

const PEERJS_CDN = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';

function loadPeerJs() {
  if (typeof window.Peer !== 'undefined') return Promise.resolve(window.Peer);
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-peerjs]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.Peer));
      existing.addEventListener('error', () => reject(new Error('PeerJS load failed')));
      return;
    }
    const script = document.createElement('script');
    script.src = PEERJS_CDN;
    script.async = true;
    script.dataset.peerjs = 'true';
    script.onload = () => resolve(window.Peer);
    script.onerror = () => reject(new Error('PeerJS load failed'));
    document.head.appendChild(script);
  });
}

export class NetworkClient {
  constructor(onMessage, onStatus) {
    this.onMessage = onMessage;
    this.onStatus = onStatus || (() => {});
    this.roomCode = null;
    this.isHost = false;
    this.mode = 'local'; // 'webrtc' | 'local'

    this.peer = null;
    this.hostConn = null;
    this.clientConns = new Map();
    this.channel = null;
  }

  peerIdForRoom(code) {
    return `ltw2-${code.toLowerCase()}`;
  }

  async createRoom(roomCode, player) {
    this.leaveRoom();
    this.roomCode = roomCode.toUpperCase();
    this.isHost = true;
    this.setupBroadcastChannel();
    this.onStatus('جاري إنشاء غرفة أونلاين...', 'local');

    try {
      const Peer = await loadPeerJs();
      await new Promise((resolve, reject) => {
        const peer = new Peer(this.peerIdForRoom(this.roomCode), { debug: 0 });
        this.peer = peer;
        const timeout = setTimeout(() => reject(new Error('timeout')), 7000);

        peer.on('open', () => {
          clearTimeout(timeout);
          this.mode = 'webrtc';
          this.onStatus('متصل أونلاين (WebRTC)', 'online');
          resolve();
        });

        peer.on('connection', (conn) => {
          this.setupHostConnection(conn);
        });

        peer.on('error', (err) => {
          clearTimeout(timeout);
          reject(err);
        });
      });
    } catch {
      this.mode = 'local';
      this.onStatus('وضع محلي (نفس الجهاز)', 'local');
    }

    this.broadcast({ type: 'join', player });
  }

  async joinRoom(roomCode, player) {
    this.leaveRoom();
    this.roomCode = roomCode.toUpperCase();
    this.isHost = false;
    this.setupBroadcastChannel();
    this.onStatus('جاري الاتصال بالغرفة...', 'local');

    try {
      const Peer = await loadPeerJs();
      await new Promise((resolve, reject) => {
        const peer = new Peer(undefined, { debug: 0 });
        this.peer = peer;
        const timeout = setTimeout(() => reject(new Error('timeout')), 8000);

        peer.on('open', () => {
          const conn = peer.connect(this.peerIdForRoom(this.roomCode), { reliable: true });
          this.hostConn = conn;

          conn.on('open', () => {
            clearTimeout(timeout);
            this.mode = 'webrtc';
            this.onStatus('متصل بالغرفة أونلاين', 'online');
            conn.send({ type: 'join', roomCode: this.roomCode, player });
            resolve();
          });

          conn.on('data', (data) => {
            if (data) this.onMessage(data);
          });

          conn.on('close', () => {
            this.onStatus('انقطع الاتصال بالمضيف', 'local');
          });

          conn.on('error', (err) => {
            clearTimeout(timeout);
            reject(err);
          });
        });

        peer.on('error', (err) => {
          clearTimeout(timeout);
          reject(err);
        });
      });
    } catch {
      this.mode = 'local';
      this.onStatus('تعذر الأونلاين — وضع محلي', 'local');
      this.broadcast({ type: 'join', player });
    }
  }

  setupHostConnection(conn) {
    conn.on('open', () => {
      this.clientConns.set(conn.peer, conn);
    });

    conn.on('data', (data) => {
      if (!data) return;
      // Relay to all other connected clients (star topology)
      for (const [peerId, other] of this.clientConns.entries()) {
        if (peerId !== conn.peer && other.open) {
          other.send(data);
        }
      }
      this.onMessage(data);
    });

    conn.on('close', () => {
      this.clientConns.delete(conn.peer);
    });
  }

  setupBroadcastChannel() {
    if (typeof BroadcastChannel === 'undefined') return;
    this.channel = new BroadcastChannel(`ltw2-room-${this.roomCode}`);
    this.channel.onmessage = (event) => {
      if (event && event.data) {
        this.onMessage(event.data);
      }
    };
  }

  broadcast(payload) {
    if (!this.roomCode) return;
    const envelope = {
      ...payload,
      roomCode: this.roomCode,
      sentAt: Date.now()
    };

    if (this.isHost) {
      for (const conn of this.clientConns.values()) {
        if (conn.open) conn.send(envelope);
      }
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send(envelope);
    }

    if (this.channel) {
      this.channel.postMessage(envelope);
    }
  }

  sendScore(player) {
    this.broadcast({ type: 'score', player });
  }

  sendHit(attacker, targetId, damage, zone) {
    this.broadcast({ type: 'hit', attacker, targetId, damage, zone });
  }

  sendStartMatch(durationSec) {
    this.broadcast({ type: 'start', durationSec });
  }

  leaveRoom() {
    if (this.hostConn) {
      this.hostConn.close();
      this.hostConn = null;
    }
    for (const conn of this.clientConns.values()) {
      conn.close();
    }
    this.clientConns.clear();
    if (this.peer) {
      this.peer.destroy();
      this.peer = null;
    }
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
    this.roomCode = null;
    this.isHost = false;
    this.mode = 'local';
  }
}
