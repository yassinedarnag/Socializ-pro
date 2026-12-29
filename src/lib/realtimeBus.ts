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
  res: Response;
};

const subscribers = new Map<string, Subscriber>();

export function registerSseClient(id: string, workspaceId: string, res: Response) {
  subscribers.set(id, { id, workspaceId, res });
  const heartbeat = setInterval(() => {
    try {
      res.write(`event: ping\ndata: ${JSON.stringify({ t: Date.now() })}\n\n`);
    } catch {
      clearInterval(heartbeat);
      subscribers.delete(id);
    }
  }, 25000);

  return () => {
    clearInterval(heartbeat);
    subscribers.delete(id);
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
      subscribers.delete(id);
    }
  }
}

export function getActiveSseSubscriberCount(workspaceId?: string): number {
  if (!workspaceId) return subscribers.size;
  let count = 0;
  for (const sub of subscribers.values()) {
    if (sub.workspaceId === workspaceId) count += 1;
  }
  return count;
}
