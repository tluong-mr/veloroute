import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const SUPABASE_CDN = 'https://esm.sh/@supabase/supabase-js@2.121.0';
const EVENTS = ['state', 'snap-req', 'snap', 'start', 'bye'];
const RECONNECT_DELAY_MS = 10000;

let cachedClient = null;

async function getClient() {
  if (cachedClient) return cachedClient;
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error('Supabase is not configured in src/config.js');
  }
  const { createClient } = await import(SUPABASE_CDN);
  cachedClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
    realtime: { worker: true },
    auth: { persistSession: false },
  });
  return cachedClient;
}

/**
 * Connects to a public Supabase Realtime Broadcast channel `ride:${code}`.
 * Matches the Room transport contract:
 *   { send(event, payload), onMessage(fn), onStatus(fn), close() }
 */
export async function connectSupabase(code) {
  const client = await getClient();
  const channelName = `ride:${String(code || '').toUpperCase()}`;

  const msgListeners = [];
  const statusListeners = [];
  let channel = null;
  let online = false;
  let closed = false;
  let reconnectTimer = null;

  function emitStatus(next) {
    online = next === 'online';
    for (const fn of statusListeners) {
      try {
        fn(next);
      } catch {
        // Ignore listener errors
      }
    }
  }

  function clearReconnect() {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function scheduleReconnect() {
    if (closed || reconnectTimer !== null) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (closed) return;
      if (channel) {
        try {
          client.removeChannel(channel);
        } catch {
          // Ignore cleanup errors
        }
        channel = null;
      }
      subscribeChannel();
    }, RECONNECT_DELAY_MS);
  }

  function subscribeChannel() {
    if (closed) return;
    const ch = client.channel(channelName, {
      config: { broadcast: { self: false } },
    });

    for (const ev of EVENTS) {
      ch.on('broadcast', { event: ev }, (msg) => {
        if (closed) return;
        const payload = msg && typeof msg === 'object' ? msg.payload : null;
        for (const fn of msgListeners) {
          try {
            fn(ev, payload);
          } catch {
            // Ignore listener errors
          }
        }
      });
    }

    ch.subscribe((status) => {
      if (closed) return;
      if (status === 'SUBSCRIBED') {
        clearReconnect();
        emitStatus('online');
      } else {
        emitStatus('offline');
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          scheduleReconnect();
        }
      }
    });

    channel = ch;
  }

  subscribeChannel();

  return {
    send(event, payload) {
      if (closed || !online || !channel) return;
      channel.send({
        type: 'broadcast',
        event,
        payload,
      });
    },
    onMessage(fn) {
      msgListeners.push(fn);
    },
    onStatus(fn) {
      statusListeners.push(fn);
    },
    close() {
      if (closed) return;
      closed = true;
      online = false;
      clearReconnect();
      if (channel) {
        try {
          client.removeChannel(channel);
        } catch {
          // Ignore cleanup errors
        }
        channel = null;
      }
    },
  };
}
