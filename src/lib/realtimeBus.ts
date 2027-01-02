import crypto from 'node:crypto';
import type { Response } from 'express';
import pg from 'pg';
import { pgPool } from '../db/index.ts';

export interface WorkspaceRealtimeEvent {
  type: string;
  workspaceId: string;
  summary?: string;
  entityId?: string;
  timestamp: string;
}

type Subscriber = {
  id: string;
  workspaceId: string;
  uid: string;
  res: Response;
  /** False for writers and designers: they are told that something changed, but not about customers and sales. */
  seesBusiness: boolean;
  heartbeat: ReturnType<typeof setInterval>;
};

const subscribers = new Map<string, Subscriber>();

function removeSubscriber(id: string): void {
  const sub = subscribers.get(id);
  if (!sub) return;
  clearInterval(sub.heartbeat);
  subscribers.delete(id);
}

export function registerSseClient(id: string, workspaceId: string, uid: string, res: Response, seesBusiness = true) {
  removeSubscriber(id);
  const heartbeat = setInterval(() => {
    try {
      res.write(`event: ping\ndata: ${JSON.stringify({ t: Date.now() })}\n\n`);
    } catch {
      removeSubscriber(id);
    }
  }, 25000);
  heartbeat.unref?.();

  subscribers.set(id, { id, workspaceId, uid, res, seesBusiness, heartbeat });

  return () => {
    removeSubscriber(id);
  };
}

export function broadcastWorkspaceEvent(event: Omit<WorkspaceRealtimeEvent, 'timestamp'>) {
  const payload: WorkspaceRealtimeEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };
  deliver(payload);
  tellOtherServers({ event: { ...payload, summary: payload.summary?.slice(0, 500) } });
}

function deliver(event: WorkspaceRealtimeEvent) {
  const frame = `event: workspace_event\ndata: ${JSON.stringify(event)}\n\n`;
  const quiet = /^(posts?|media|picture|page|team|billing)_/.test(event.type) ? frame : `event: workspace_event\ndata: ${JSON.stringify({ type: 'workspace_changed', workspaceId: event.workspaceId, timestamp: event.timestamp })}\n\n`;
  for (const [id, sub] of subscribers.entries()) {
    if (sub.workspaceId !== event.workspaceId) continue;
    try {
      sub.res.write(sub.seesBusiness ? frame : quiet);
    } catch {
      removeSubscriber(id);
    }
  }
}

/** Ends live updates for someone who was removed from a workspace. */
export function disconnectUser(workspaceId: string, uid: string): void {
  endUpdates(workspaceId, uid);
  tellOtherServers({ removed: { workspaceId, uid } });
}

function endUpdates(workspaceId: string, uid: string): void {
  for (const [id, sub] of Array.from(subscribers.entries())) {
    if (sub.workspaceId !== workspaceId || sub.uid !== uid) continue;
    sub.res.end();
    removeSubscriber(id);
  }
}

export function closeAllSseClients(reason = 'server_shutdown'): number {
  const count = subscribers.size;
  const frame = `event: shutdown\ndata: ${JSON.stringify({ reason, timestamp: new Date().toISOString() })}\n\n`;
  for (const [id, sub] of Array.from(subscribers.entries())) {
    try {
      sub.res.write(frame);
      sub.res.end();
    } catch {
      // Client already disconnected
    } finally {
      removeSubscriber(id);
    }
  }
  return count;
}

export function getActiveSseSubscriberCount(workspaceId?: string): number {
  if (!workspaceId) return subscribers.size;
  let count = 0;
  for (const sub of subscribers.values()) {
    if (sub.workspaceId === workspaceId) count += 1;
  }
  return count;
}

// ---- several servers ----
// Each person is connected to one server, but the change may happen on another one. PostgreSQL carries
// the news between them, so no extra program is needed.

const CHANNEL = 'app_live_updates';
const SERVER_ID = crypto.randomUUID();
const CHECK_MS = 20_000;
interface News {
  event?: WorkspaceRealtimeEvent;
  removed?: { workspaceId: string; uid: string };
}
let listener: pg.Client | null = null;
let listening = false;
let wanted = false;
let wasConnected = false;
let retry: ReturnType<typeof setTimeout> | undefined;

function tellOtherServers(news: News): void {
  if (!wanted) return;
  pgPool.query('SELECT pg_notify($1, $2)', [CHANNEL, JSON.stringify({ from: SERVER_ID, ...news })]).catch((err) => console.error('Live update did not reach the other servers', err));
}

async function connectListener(): Promise<void> {
  const client = new pg.Client({ host: process.env['SQL_HOST'], user: process.env['SQL_USER'], password: process.env['SQL_PASSWORD'], database: process.env['SQL_DB_NAME'], connectionTimeoutMillis: 10_000, keepAlive: true, application_name: 'live updates' });
  let check: ReturnType<typeof setInterval> | undefined;
  let over = false;
  const lost = (err?: unknown) => {
    if (over) return;
    over = true;
    clearInterval(check);
    if (listener === client) listener = null;
    listening = false;
    client.end().catch(() => undefined);
    if (!wanted) return;
    console.error('The connection for live updates was lost; trying again', err instanceof Error ? err.message : '');
    retry = setTimeout(() => void connectListener(), 2000);
    retry.unref();
  };
  client.on('error', lost);
  client.on('end', () => lost());
  client.on('notification', ({ payload }) => {
    try {
      const { from, event, removed } = JSON.parse(payload ?? '') as News & { from: string };
      if (from === SERVER_ID) return;
      if (event) deliver(event);
      if (removed) endUpdates(removed.workspaceId, removed.uid);
    } catch (err) {
      console.error('A live update could not be read', err);
    }
  });
  listener = client;
  try {
    await client.connect();
    await client.query(`LISTEN ${CHANNEL}`);
  } catch (err) {
    return lost(err);
  }
  if (!wanted) return lost();
  listening = true;
  // A dead line does not always report itself.
  check = setInterval(() => {
    const late = setTimeout(() => lost(new Error('No answer.')), 5000);
    client.query('SELECT 1').then(() => clearTimeout(late), lost);
  }, CHECK_MS);
  check.unref();
  // News may have been missed in between, so open pages load their data again.
  if (wasConnected) for (const workspaceId of new Set([...subscribers.values()].map((s) => s.workspaceId))) deliver({ type: 'workspace_changed', workspaceId, summary: '', timestamp: new Date().toISOString() });
  wasConnected = true;
}

export function startSharedUpdates(): void {
  if (wanted) return;
  wanted = true;
  void connectListener();
}

export async function stopSharedUpdates(): Promise<void> {
  wanted = false;
  clearTimeout(retry);
  await listener?.end().catch(() => undefined);
}

/** False: changes made on another server do not arrive here right now. */
export const isSharingUpdates = () => listening;
