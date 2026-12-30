/**
 * Abstract Transport Layer (Dual Mode: 'local' | 'firebase')
 * - โหมด 'local': ใช้ BroadcastChannel + localStorage fallback (ออฟไลน์ข้ามแท็บทันที)
 * - โหมด 'firebase': ใช้ Firebase Realtime Database (Modular ESM CDN, Auto-reconnect,
 *   ตรวจจับสถานะ connected / reconnecting / offline ผ่าน .info/connected)
 */

import { CONFIG } from './config.js';
import { generateId } from './utils.js';

export const TRANSPORT_EVENTS = {
  PING: 'ping',
  PONG: 'pong',
  LAUNCH_REQUEST: 'launch_request',
  PLANE_QUEUED: 'plane_queued',
  PLANE_STARTED: 'plane_started',
  PLANE_RESULT: 'plane_result',
  TV_STATE: 'tv_state',
  AIRSPACE_STATUS: 'airspace_status',
  STEER_INPUT: 'steer_input',
  LANE_ACK: 'lane_ack',
  ROUND_CANCELLED: 'round_cancelled',
};

export const CONNECTION_STATUS = {
  CONNECTED: 'connected',
  RECONNECTING: 'reconnecting',
  SLEEPING: 'sleeping',
  OFFLINE: 'offline',
};

const FIREBASE_SDK_VERSION = '10.12.5';

function resolveTransportMode(configuredMode) {
  if (configuredMode === 'local' || configuredMode === 'firebase') return configuredMode;
  try {
    const search = typeof window !== 'undefined' ? window.location?.search : '';
    if (search) {
      const q = new URLSearchParams(search).get('mode');
      if (q === 'local' || q === 'firebase') return q;
    }
    const host = typeof window !== 'undefined' ? window.location?.hostname || '' : '';
    const hasDb = Boolean(CONFIG.transport.firebase?.databaseURL);
    const isLocalHostOrLan =
      !host ||
      ['localhost', '127.0.0.1', '::1'].includes(host) ||
      /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(host) ||
      host.endsWith('.trycloudflare.com');
    return hasDb && !isLocalHostOrLan ? 'firebase' : 'local';
  } catch {
    return 'local';
  }
}

// RTDB onValue still delivers one complete state to the phones. Send only
// changed fields between full frames so the waiting queue isn't resent on every tick.
export function racePatch(prev, next) {
  if (!prev || prev.payload.phase !== 'flying' || next.payload.phase !== 'flying' ||
      prev.payload.round !== next.payload.round || prev.sender !== next.sender ||
      prev.payload.seats.length !== next.payload.seats.length) return null;
  const patch = { id: next.id, ts: next.ts };
  function diff(a, b, path) {
    if (a === b) return;
    if (a && b && typeof a === 'object' && typeof b === 'object' &&
        Array.isArray(a) === Array.isArray(b) && (!Array.isArray(a) || a.length === b.length)) {
      for (const key of Object.keys(b)) diff(a[key], b[key], path + '/' + key);
      for (const key of Object.keys(a)) if (!(key in b)) patch[path + '/' + key] = null;
    } else patch[path] = b ?? null;
  }
  diff(prev.payload, next.payload, 'payload');
  return patch;
}

export class Transport {
  /**
   * @param {Object} options
   * @param {'tv'|'play'} options.role
   * @param {'auto'|'local'|'firebase'} [options.mode]
   * @param {string} [options.clientId]
   */
  constructor({ role = 'play', mode = CONFIG.transport.mode, clientId = null } = {}) {
    this.role = role;
    this.mode = resolveTransportMode(mode);
    this.clientId = clientId || generateId(role);

    this.status = CONNECTION_STATUS.RECONNECTING;
    this.listeners = new Map();
    this.statusListeners = new Set();
    this.seenMessageIds = new Set();

    // Local handles
    this._bc = null;
    this._onStorageBound = null;
    this._ws = null;
    this._wsReady = false;
    this._wsReconnectTimer = null;
    this._lanEventSource = null;
    this._lanRelayAvailable = false;
    this._heartbeatTimer = null;
    this._lastPeerSeenAt = 0;

    // Firebase handles
    this._fb = null;
    this._fbUnsubs = [];
    this._fbStartedAt = 0;

    // Browser network status listeners
    this._onOnlineBound = null;
    this._onOfflineBound = null;
    this._connected = false;
    this._sleeping = false;
  }

  async connect() {
    if (this._connected) return this;
    this._connected = true;
    this._sleeping = false;

    this._onOnlineBound = () => {
      if (this.mode === 'firebase' && this.status === CONNECTION_STATUS.OFFLINE) {
        this._setStatus(CONNECTION_STATUS.RECONNECTING);
      }
    };
    this._onOfflineBound = () => {
      if (this.mode === 'firebase') {
        this._setStatus(CONNECTION_STATUS.OFFLINE);
      }
    };
    window.addEventListener('online', this._onOnlineBound);
    window.addEventListener('offline', this._onOfflineBound);

    if (this.mode === 'firebase') {
      const hasFirebaseUrl = Boolean(CONFIG.transport.firebase?.databaseURL);
      if (!hasFirebaseUrl) {
        console.warn('[Transport] ยังไม่ได้ตั้งค่า Firebase databaseURL — สลับไปใช้โหมด local อัตโนมัติ');
        this.mode = 'local';
      } else {
        try {
          await this._connectFirebase();
          return this;
        } catch (err) {
          console.error('[Transport] เชื่อมต่อ Firebase ไม่สำเร็จ — สลับไปใช้โหมด local:', err);
          this.mode = 'local';
        }
      }
    }

    this._connectLocal();
    return this;
  }

  disconnect(nextStatus = CONNECTION_STATUS.OFFLINE) {
    this._connected = false;
    this._sleeping = nextStatus === CONNECTION_STATUS.SLEEPING;

    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }

    if (this._bc) {
      try {
        this._bc.close();
      } catch {
        // ignore
      }
      this._bc = null;
    }

    if (this._onStorageBound) {
      window.removeEventListener('storage', this._onStorageBound);
      this._onStorageBound = null;
    }

    if (this._wsReconnectTimer) {
      clearTimeout(this._wsReconnectTimer);
      this._wsReconnectTimer = null;
    }

    if (this._ws) {
      try {
        this._ws.close();
      } catch {
        // ignore
      }
      this._ws = null;
      this._wsReady = false;
    }

    if (this._lanEventSource) {
      try {
        this._lanEventSource.close();
      } catch {
        // ignore
      }
      this._lanEventSource = null;
      this._lanRelayAvailable = false;
    }

    if (this._onOnlineBound) {
      window.removeEventListener('online', this._onOnlineBound);
      this._onOnlineBound = null;
    }

    if (this._onOfflineBound) {
      window.removeEventListener('offline', this._onOfflineBound);
      this._onOfflineBound = null;
    }

    for (const unsub of this._fbUnsubs) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
    this._fbUnsubs = [];

    // ตัด WebSocket ของ Firebase จริงๆ ด้วย goOffline() เพื่อคืนโควต้า 100 เครื่องพร้อมกันทันที!
    if (this._fb?.db && this._fb?.dbMod?.goOffline) {
      try {
        this._fb.dbMod.goOffline(this._fb.db);
      } catch {
        // ignore
      }
    }
    this._fb = null;

    this._setStatus(nextStatus);
  }

  /**
   * พักการเชื่อมต่อชั่วคราว (คืนสล็อต Firebase/WS ทันทีเมื่อเล่นจบ พักจอ หรือไม่ใช้งาน)
   */
  sleep() {
    if (!this._connected && this._sleeping) return;
    this.disconnect(CONNECTION_STATUS.SLEEPING);
  }

  /**
   * ปลุกการเชื่อมต่อกลับมาใหม่ทันทีเมื่อผู้เล่นแตะจอหรือกดเล่นรอบใหม่
   */
  async wake() {
    if (this._connected && !this._sleeping) return this;
    this._sleeping = false;
    return this.connect();
  }

  isSleeping() {
    return this._sleeping;
  }

  send(type, payload = {}) {
    const isHighFreqSteer = type === TRANSPORT_EVENTS.STEER_INPUT;
    const envelope = {
      id: isHighFreqSteer
        ? `s_${this.clientId}_${payload?.seq || Date.now()}`
        : generateId('msg'),
      type,
      sender: this.clientId,
      role: this.role,
      payload,
      ts: Date.now(),
    };

    if (!isHighFreqSteer) {
      this._rememberMessageId(envelope.id);
    }

    if (this.mode === 'local') {
      this._sendLocal(envelope);
    } else if (this.mode === 'firebase') {
      this._sendFirebase(envelope);
    }

    return envelope;
  }

  on(type, handler) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type).add(handler);
    return () => this.off(type, handler);
  }

  off(type, handler) {
    const set = this.listeners.get(type);
    if (set) set.delete(handler);
  }

  onStatusChange(handler) {
    this.statusListeners.add(handler);
    handler(this.status);
    return () => this.statusListeners.delete(handler);
  }

  getStatus() {
    return this.status;
  }

  getMode() {
    return this.mode;
  }

  isWebSocketOpen() {
    return Boolean(this._wsReady && this._ws && this._ws.readyState === WebSocket.OPEN);
  }

  /* ========================================================================
     Local Transport (BroadcastChannel + localStorage fallback)
     ======================================================================== */

  _connectLocal() {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this._bc = new BroadcastChannel(CONFIG.transport.channelName);
        this._bc.onmessage = (event) => this._handleIncoming(event.data);
      } catch (err) {
        console.warn('[Transport] BroadcastChannel unavailable, using localStorage fallback:', err);
        this._bc = null;
      }
    }

    this._onStorageBound = (event) => {
      if (event.key !== CONFIG.transport.storageKey || !event.newValue) return;
      try {
        const data = JSON.parse(event.newValue);
        this._handleIncoming(data);
      } catch {
        // ignore invalid json
      }
    };
    window.addEventListener('storage', this._onStorageBound);

    // 3. Native WebSocket (/ws) สำหรับ 4G/5G + LAN ความหน่วงต่ำสุด
    if (
      typeof WebSocket !== 'undefined' &&
      (window.location.protocol === 'http:' || window.location.protocol === 'https:')
    ) {
      this._connectWebSocket();
    }

    // 4. SSE สำรอง (/api/events) กรณี Proxy บางแห่งไม่รองรับ WebSocket
    if (
      typeof EventSource !== 'undefined' &&
      (window.location.protocol === 'http:' || window.location.protocol === 'https:')
    ) {
      try {
        const sseUrl = `/api/events?role=${encodeURIComponent(this.role)}&id=${encodeURIComponent(this.clientId)}`;
        const es = new EventSource(sseUrl);
        es.onopen = () => {
          this._lanRelayAvailable = true;
          if (!this._wsReady) {
            if (this.role === 'play') {
              this.send(TRANSPORT_EVENTS.PING, { role: this.role });
            } else {
              this.send(TRANSPORT_EVENTS.PONG, { role: this.role });
            }
          }
        };
        es.onmessage = (event) => {
          if (!event.data) return;
          try {
            const data = JSON.parse(event.data);
            this._handleIncoming(data);
          } catch {
            // ignore
          }
        };
        es.onerror = () => {
          if (!this._lanRelayAvailable) {
            es.close();
            this._lanEventSource = null;
          }
        };
        this._lanEventSource = es;
      } catch {
        // ignore
      }
    }

    if (this.role === 'tv') {
      this._setStatus(CONNECTION_STATUS.CONNECTED);
    } else {
      this._setStatus(CONNECTION_STATUS.RECONNECTING);
    }

    this._startHeartbeat();
  }

  _connectWebSocket() {
    if (!this._connected) return;
    try {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws?role=${encodeURIComponent(this.role)}&id=${encodeURIComponent(this.clientId)}`;
      const ws = new WebSocket(wsUrl);
      this._ws = ws;

      ws.onopen = () => {
        this._wsReady = true;
        if (this.role === 'play') {
          this.send(TRANSPORT_EVENTS.PING, { role: this.role });
        } else {
          this.send(TRANSPORT_EVENTS.PONG, { role: this.role });
        }
      };

      ws.onmessage = (event) => {
        if (!event.data) return;
        try {
          const data = JSON.parse(event.data);
          this._handleIncoming(data);
        } catch {
          // ignore
        }
      };

      const scheduleReconnect = () => {
        this._wsReady = false;
        if (!this._connected) return;
        clearTimeout(this._wsReconnectTimer);
        this._wsReconnectTimer = setTimeout(() => {
          if (this._connected) this._connectWebSocket();
        }, 700);
      };

      ws.onclose = scheduleReconnect;
      ws.onerror = () => {
        try { ws.close(); } catch {}
      };
    } catch {
      this._wsReady = false;
    }
  }

  _sendLocal(envelope) {
    const isHighFreqSteer = envelope.type === TRANSPORT_EVENTS.STEER_INPUT || envelope.type === TRANSPORT_EVENTS.LANE_ACK;

    // A closing socket may still have _wsReady set until onclose. Fall back
    // immediately, also when earlier lane changes are queued behind a stall.
    let sentViaSocket = false;
    if (this.isWebSocketOpen() && (!isHighFreqSteer || this._ws.bufferedAmount < 4096)) {
      try {
        this._ws.send(JSON.stringify(envelope));
        sentViaSocket = true;
        if (isHighFreqSteer) return;
      } catch {
        this._wsReady = false;
      }
    }

    if (this._bc) {
      try {
        this._bc.postMessage(envelope);
      } catch {
        // ignore
      }
    }

    if (!isHighFreqSteer) {
      try {
        localStorage.setItem(CONFIG.transport.storageKey, JSON.stringify(envelope));
      } catch {
        // ignore quota errors
      }
    }

    // ช่องทางสำรอง: HTTP POST เฉพาะเมื่อ WebSocket ไม่พร้อม (ไม่รอ SSE onopen กันกรณี Cloudflare ตัด SSE!)
    const isHttpOrigin =
      window.location.protocol === 'http:' || window.location.protocol === 'https:';
    if (!sentViaSocket && isHttpOrigin && typeof fetch === 'function') {
      fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(envelope),
      }).catch(() => {});
    }
  }

  /* ========================================================================
     Firebase Realtime Database Transport (Modular ESM CDN)
     ======================================================================== */

  async _connectFirebase() {
    this._setStatus(CONNECTION_STATUS.RECONNECTING);
    const fbCfg = CONFIG.transport.firebase;
    const roomId = fbCfg.roomId || 'trang-kids-day-main';

    const [{ initializeApp, getApps }, dbMod] = await Promise.all([
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-database.js`),
    ]);

    const app = getApps().length ? getApps()[0] : initializeApp(fbCfg);
    const db = dbMod.getDatabase(app);
    // ปลุก socket กลับมาเผื่อเพิ่งถูก goOffline() ตอนพักจอ/จบเกม
    try {
      dbMod.goOnline?.(db);
    } catch {
      // ignore
    }

    const eventsPath = `rooms/${roomId}/events`;
    const statePath = `rooms/${roomId}/state`;
    const eventsRef = dbMod.ref(db, eventsPath);
    const stateRef = dbMod.ref(db, statePath);
    const connectedRef = dbMod.ref(db, '.info/connected');

    this._fb = { db, dbMod, eventsRef, stateRef, eventsPath, statePath };
    this._fbStartedAt = Date.now() - 3000;

    // 1. ติดตามสถานะการเชื่อมต่อจริงจาก Firebase (.info/connected)
    const unsubConn = dbMod.onValue(connectedRef, (snap) => {
      const isOnline = Boolean(snap.val());
      if (isOnline) {
        if (this.role === 'tv') {
          if (this._fb) this._fb.lastState = null;
          this._setStatus(CONNECTION_STATUS.CONNECTED);
        } else {
          // ฝั่ง Play ให้ส่ง PING เพื่อยืนยันว่าจอ TV เปิดอยู่ด้วย
          this.send(TRANSPORT_EVENTS.PING, { role: this.role });
          this._setStatus(
            this._lastPeerSeenAt > 0 ? CONNECTION_STATUS.CONNECTED : CONNECTION_STATUS.RECONNECTING
          );
        }
      } else {
        this._setStatus(
          navigator.onLine ? CONNECTION_STATUS.RECONNECTING : CONNECTION_STATUS.OFFLINE
        );
      }
    });
    this._fbUnsubs.push(unsubConn);

    // 2. ฝั่ง Play ฟังสถานะล่าสุดจากโหนดเดี่ยว `state` (ได้ข้อมูลรอบ/คิวทันทีที่สแกนหรือปลุกจอ ไม่เปลืองโควต้า!)
    if (this.role === 'play') {
      const unsubState = dbMod.onValue(stateRef, (snap) => {
        const envelope = snap.val();
        if (!envelope || typeof envelope !== 'object') return;
        this._handleIncoming(envelope);
      });
      this._fbUnsubs.push(unsubState);
    }

    // 3. รับ Event ใหม่ล่าสุดแบบ Real-time
    const recentQuery = dbMod.query(eventsRef, dbMod.limitToLast(30));
    const unsubChild = dbMod.onChildAdded(recentQuery, (snap) => {
      const envelope = snap.val();
      if (!envelope || typeof envelope !== 'object') return;
      // ข้ามข้อความเก่าที่ค้างอยู่ในฐานข้อมูลก่อนหน้านี้
      if (envelope.ts && envelope.ts < this._fbStartedAt) return;

      this._handleIncoming(envelope);

      // ฝั่ง TV ช่วยลบโหนดข้อความที่ประมวลผลแล้วหลัง 12 วินาที เพื่อไม่ให้ฐานข้อมูลโตทั้งวัน
      if (this.role === 'tv') {
        setTimeout(() => {
          dbMod.remove(snap.ref).catch(() => {});
        }, 12000);
      }
    });
    this._fbUnsubs.push(unsubChild);

    this._startHeartbeat();
  }

  _sendFirebase(envelope) {
    if (!this._fb) return;
    const { dbMod, eventsRef, stateRef } = this._fb;
    // เขียนทับโหนดเดี่ยวสำหรับ AIRSPACE_STATUS เพื่อไม่ให้ฐานข้อมูลบวมและมือถือใหม่เห็นสถานะทันที!
    if (envelope.type === TRANSPORT_EVENTS.AIRSPACE_STATUS && this.role === 'tv') {
      const fb = this._fb;
      const patch = envelope.ts - fb.fullAt < 1000 ? racePatch(fb.lastState, envelope) : null;
      if (!patch) fb.fullAt = envelope.ts;
      fb.lastState = envelope;
      const write = patch ? dbMod.update(stateRef, patch) : dbMod.set(stateRef, envelope);
      write.catch((err) => {
        fb.lastState = null;
        console.warn('[Transport] Firebase state write error:', err);
      });
      return;
    }
    dbMod.push(eventsRef, envelope).catch((err) => {
      console.warn('[Transport] Firebase push error:', err);
    });
  }

  /* ========================================================================
     Heartbeat & Message Dispatch
     ======================================================================== */

  _startHeartbeat() {
    const isFb = this.mode === 'firebase';
    const intervalMs = isFb
      ? CONFIG.transport.firebaseHeartbeatIntervalMs || 15000
      : CONFIG.transport.heartbeatIntervalMs;
    const timeoutMs = isFb
      ? Math.max(25000, CONFIG.transport.connectionTimeoutMs * 3)
      : CONFIG.transport.connectionTimeoutMs;

    if (this.role === 'play') {
      this.send(TRANSPORT_EVENTS.PING, { role: this.role });
    } else if (this.role === 'tv' && !isFb) {
      this.send(TRANSPORT_EVENTS.PONG, { role: this.role });
    }

    this._heartbeatTimer = setInterval(() => {
      if (!this._connected) return;

      if (this.role === 'play') {
        this.send(TRANSPORT_EVENTS.PING, { role: this.role });
        const elapsed = Date.now() - this._lastPeerSeenAt;
        if (this._lastPeerSeenAt > 0 && elapsed > timeoutMs) {
          this._setStatus(
            navigator.onLine ? CONNECTION_STATUS.RECONNECTING : CONNECTION_STATUS.OFFLINE
          );
        }
      } else if (this.role === 'tv' && !isFb) {
        // ในโหมด Firebase ฝั่ง TV อัปเดตโหนด state และตอบ PING เท่านั้น ไม่ต้อง push PONG รัวๆ
        this.send(TRANSPORT_EVENTS.PONG, { role: this.role });
      }
    }, intervalMs);
  }

  _handleIncoming(envelope) {
    if (!envelope || typeof envelope !== 'object' || !envelope.id || !envelope.type) {
      return;
    }

    if (envelope.sender === this.clientId) return;

    // ห้ามใช้ seenMessageIds ดักทิ้ง steer_input เด็ดขาด! (กันการชน ID หลังรีโหลด และไม่ให้ล้างคิว 300 ID!)
    if (envelope.type !== TRANSPORT_EVENTS.STEER_INPUT) {
      if (this.seenMessageIds.has(envelope.id)) return;
      this._rememberMessageId(envelope.id);
    }

    if (envelope.type === TRANSPORT_EVENTS.PING && this.role === 'tv') {
      this.send(TRANSPORT_EVENTS.PONG, { replyTo: envelope.sender });
    }

    if (
      this.role === 'play' &&
      (envelope.type === TRANSPORT_EVENTS.PONG || envelope.role === 'tv')
    ) {
      this._lastPeerSeenAt = Date.now();
      this._setStatus(CONNECTION_STATUS.CONNECTED);
    }

    const exact = this.listeners.get(envelope.type);
    if (exact) {
      for (const fn of exact) {
        try {
          fn(envelope.payload, envelope);
        } catch (err) {
          console.error(`[Transport] Listener error on "${envelope.type}":`, err);
        }
      }
    }

    const wildcard = this.listeners.get('*');
    if (wildcard) {
      for (const fn of wildcard) {
        try {
          fn(envelope.payload, envelope);
        } catch (err) {
          console.error('[Transport] Wildcard listener error:', err);
        }
      }
    }
  }

  _rememberMessageId(id) {
    this.seenMessageIds.add(id);
    if (this.seenMessageIds.size > 300) {
      const oldest = this.seenMessageIds.values().next().value;
      this.seenMessageIds.delete(oldest);
    }
  }

  _setStatus(nextStatus) {
    if (this.status === nextStatus) return;
    this.status = nextStatus;
    for (const fn of this.statusListeners) {
      try {
        fn(nextStatus);
      } catch (err) {
        console.error('[Transport] Status listener error:', err);
      }
    }
  }
}

export function createTransport(options) {
  return new Transport(options);
}


