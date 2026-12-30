import type { Response } from 'express';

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
  heartbeat: ReturnType<typeof setInterval>;
};

const subscribers = new Map<string, Subscriber>();

function removeSubscriber(id: string): void {
  const sub = subscribers.get(id);
  if (!sub) return;
  clearInterval(sub.heartbeat);
  subscribers.delete(id);
}

export function registerSseClient(id: string, workspaceId: string, uid: string, res: Response) {
  removeSubscriber(id);
  const heartbeat = setInterval(() => {
    try {
      res.write(`event: ping\ndata: ${JSON.stringify({ t: Date.now() })}\n\n`);
    } catch {
      removeSubscriber(id);
    }
  }, 25000);
  heartbeat.unref?.();

  subscribers.set(id, { id, workspaceId, uid, res, heartbeat });

  return () => {
    removeSubscriber(id);
  };
}

export function broadcastWorkspaceEvent(event: Omit<WorkspaceRealtimeEvent, 'timestamp'>) {
  const payload: WorkspaceRealtimeEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };
  const frame = `event: workspace_event\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [id, sub] of subscribers.entries()) {
    if (sub.workspaceId !== event.workspaceId) continue;
    try {
      sub.res.write(frame);
    } catch {
      removeSubscriber(id);
    }
  }
}

/** Ends live updates for someone who was removed from a workspace. */
export function disconnectUser(workspaceId: string, uid: string): void {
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
