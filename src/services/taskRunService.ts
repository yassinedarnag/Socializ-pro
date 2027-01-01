import crypto from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { aiAgents, approvals, auditLogs, notifications, ragQueryLogs, taskExecutions, tasks } from '../db/schema.ts';
import { checkAgentSpendCap } from '../lib/agentPlatform.ts';
import { generateProviderCompletion, runHybridRagSearch, type ProviderConfig } from '../lib/aiRouter.ts';
import { evaluateAutonomyGate } from '../utils/bosMetrics.ts';
import { buildRagPromptContext } from '../utils/ragEngine.ts';

const newId = (prefix: string) => `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
const fingerprint = (text: string) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);

type Task = typeof tasks.$inferSelect;
type Agent = typeof aiAgents.$inferSelect;

export type TaskRunResult =
  | { ok: true; task: Task; execution: typeof taskExecutions.$inferSelect }
  | { ok: false; httpStatus: number; error: string; awaitingApproval?: boolean; details?: Record<string, unknown> };

const APPROVAL_THRESHOLD_USD = 1000;

async function isApproved(task: Task): Promise<boolean> {
  if (!task.approvalId) return false;
  const [row] = await db.select({ status: approvals.status }).from(approvals).where(eq(approvals.id, task.approvalId));
  return row?.status === 'approved';
}

async function askForApproval(workspaceId: string, task: Task, agent: Agent, reason: string) {
  await db.transaction(async (tx) => {
    const id = newId('apr');
    await tx.insert(approvals).values({
      id,
      workspaceId,
      title: `Execute ${task.taskCode}: ${task.title}`,
      category: task.category,
      taskId: task.id,
      departmentId: task.departmentId,
      requesterId: agent.id,
      amountUsd: task.estimatedCostUsd || null,
      riskLevel: task.estimatedCostUsd >= APPROVAL_THRESHOLD_USD ? 'high' : 'medium',
      status: 'pending',
      description: task.description || task.title,
      rationale: reason,
    });
    await tx.update(tasks).set({ status: 'awaiting_approval', approvalId: id }).where(eq(tasks.id, task.id));
  });
}

/**
 * One AI employee does one task: the checks, the lock, the AI answer and the record of the run.
 * Both "run this task" and "run all ready tasks" go through here.
 */
export async function runTaskWithAgent(params: {
  workspaceId: string;
  task: Task;
  agent: Agent;
  provider: ProviderConfig;
  actorUid: string;
}): Promise<TaskRunResult> {
  const { workspaceId, task, agent, provider, actorUid } = params;
  const startMs = Date.now();
  if (agent.status === 'paused') return { ok: false, httpStatus: 409, error: `${agent.name} is currently paused.` };

  if (task.status === 'awaiting_approval') {
    return { ok: false, httpStatus: 409, awaitingApproval: true, error: 'Task is waiting for human approval before execution.' };
  }
  const gate = evaluateAutonomyGate(agent, task, APPROVAL_THRESHOLD_USD);
  if (gate.requiresApproval && !(await isApproved(task))) {
    await askForApproval(workspaceId, task, agent, gate.reason);
    return { ok: false, httpStatus: 409, awaitingApproval: true, error: `Sent for approval first: ${gate.reason}` };
  }

  const budget = await checkAgentSpendCap(workspaceId, agent.id, Number(agent.costPerRunUsd ?? 0));
  if (!budget.allowed) {
    return {
      ok: false,
      httpStatus: 402,
      error: `${agent.name} blocked by spend cap: ${budget.reason}`,
      details: { spentThisMonthUsd: budget.spentThisMonthUsd, monthlyCapUsd: budget.monthlyCapUsd },
    };
  }

  // Only one run can take the lock, even when two people press the button together.
  const locked = await db
    .update(tasks)
    .set({ lockedBy: newId('lock'), status: 'in_progress' })
    .where(and(eq(tasks.id, task.id), isNull(tasks.lockedBy)))
    .returning({ id: tasks.id });
  if (locked.length === 0) return { ok: false, httpStatus: 409, error: 'Task is already locked and executing.' };
  await db.update(aiAgents).set({ status: 'executing' }).where(eq(aiAgents.id, agent.id));

  const record = (action: string, details: string, title: string, body: string, category: string) =>
    Promise.all([
      db.insert(auditLogs).values({ id: newId('aud'), workspaceId, actorUid, actorName: agent.name, action, entityType: 'task', entityId: task.id, details }),
      db.insert(notifications).values({ id: newId('ntf'), workspaceId, title, body, category }),
    ]);

  const model = provider.providerType === 'gemini' ? agent.model : provider.chatModel;
  try {
    const rag = await runHybridRagSearch({
      workspaceId,
      query: `${task.title} ${task.objective || ''} ${task.description || ''}`,
      mode: 'hybrid',
      topK: 5,
      allowedScopes: agent.knowledgeScopes.length ? agent.knowledgeScopes : undefined,
      providerId: provider.id,
    });
    const { contextText, usedCitations } = buildRagPromptContext(rag.ranked, 5000);
    const prompt = [
      `TASK: ${task.taskCode} — ${task.title}`,
      task.objective ? `OBJECTIVE: ${task.objective}` : '',
      task.description ? `DETAILS: ${task.description}` : '',
      agent.memoryNotes.length ? `AGENT PERSISTENT MEMORY:\n${agent.memoryNotes.map((m) => `- ${m}`).join('\n')}` : '',
      contextText ? `AUTHORIZED COMPANY KNOWLEDGE (cite inline as [KB-n]):\n${contextText}` : '',
      'Provide a structured deliverable with: Executive Summary, Actionable Output, Risks/Caveats, and Recommended Next Step. Do NOT invent metrics or claim external APIs were executed.',
    ]
      .filter(Boolean)
      .join('\n\n');

    if (usedCitations.length > 0) {
      await db.insert(ragQueryLogs).values({
        id: newId('rag'),
        workspaceId,
        query: `${task.taskCode}: ${task.title}`,
        providerId: provider.id,
        providerName: provider.name,
        model,
        retrievalMode: rag.usedDenseEmbedding ? 'hybrid' : 'bm25',
        chunksRetrieved: usedCitations.length,
        citedDocIds: Array.from(new Set(usedCitations.map((c) => c.chunk.documentId))),
        topScore: usedCitations[0].finalScore,
        answer: `Gave ${usedCitations.length} part(s) of the knowledge base to ${agent.name}.`,
        latencyMs: rag.latencyMs,
        status: 'succeeded',
      });
    }

    const answer = await generateProviderCompletion(provider, agent.instructions, prompt, { modelOverride: model });
    const latencyMs = Date.now() - startMs;
    const hash = fingerprint(`${task.id}:${agent.id}:${answer.text}`);
    const saved = await db.transaction(async (tx) => {
      const [execution] = await tx
        .insert(taskExecutions)
        .values({
          id: newId('exe'),
          workspaceId,
          taskId: task.id,
          agentId: agent.id,
          model: answer.model,
          status: 'completed',
          outputSummary: answer.text.slice(0, 220),
          fullOutput: answer.text,
          latencyMs,
          estimatedCostUsd: answer.estimatedCostUsd,
          verificationHash: hash,
        })
        .returning();
      const [done] = await tx
        .update(tasks)
        .set({ status: 'completed', output: answer.text, error: null, verificationHash: hash, lockedBy: null, completedAt: new Date() })
        .where(eq(tasks.id, task.id))
        .returning();
      await tx.update(aiAgents).set({ status: 'active' }).where(eq(aiAgents.id, agent.id));
      return { execution, task: done };
    });
    await record(
      'task.executed',
      `Completed ${task.taskCode} in ${latencyMs}ms (hash ${hash}).`,
      `Task Completed: ${task.taskCode}`,
      `${agent.name} completed "${task.title}" (${latencyMs}ms).`,
      'success',
    );
    return { ok: true, ...saved };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI execution error';
    await db.transaction(async (tx) => {
      await tx.insert(taskExecutions).values({
        id: newId('exe'),
        workspaceId,
        taskId: task.id,
        agentId: agent.id,
        model,
        status: 'failed',
        outputSummary: 'Execution failed',
        errorMessage: msg,
        latencyMs: Date.now() - startMs,
        // A failed call can still be charged; the amount is not known.
        estimatedCostUsd: null,
        verificationHash: fingerprint(`${task.id}:ERR:${msg}`),
      });
      await tx
        .update(tasks)
        .set({ status: 'failed', error: msg, lockedBy: null, retryCount: sql`${tasks.retryCount} + 1` })
        .where(eq(tasks.id, task.id));
      await tx.update(aiAgents).set({ status: 'error' }).where(eq(aiAgents.id, agent.id));
    });
    await record('task.failed', msg, `AI Execution Failed: ${task.taskCode}`, `${agent.name} encountered an error: ${msg}`, 'error');
    return { ok: false, httpStatus: 502, error: msg };
  }
}
