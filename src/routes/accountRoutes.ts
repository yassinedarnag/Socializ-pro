import type { Express } from 'express';
import { and, asc, desc, eq, gte, like } from 'drizzle-orm';
import { INVITABLE_ROLES, ROLE_LABEL, roleCan, toCustomerRole, type CustomerRole } from '../config/customerRoles.ts';
import { db } from '../db/index.ts';
import { auditLogs, postComments, posts, saasPlans, users, workspaceMembers, workspaces, workspaceUsageMonthly } from '../db/schema.ts';
import { broadcastWorkspaceEvent, disconnectUser } from '../lib/realtimeBus.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import { HttpError } from '../middleware/security.ts';
import { assertEnumValue, assertNonEmptyString, optionalString } from '../middleware/validate.ts';
import { computeBusinessFacts, newId, recordActivity, requirePeriod } from '../services/businessIntelligenceService.ts';
import { ensureMonthlyUsage, ensureWorkspaceSubscription } from '../services/saasPlatformService.ts';
import { acceptInvite, changeRole, getSeats, inviteMember, listClientIds, removeMember, renewInvite } from '../services/teamService.ts';
import { countClients } from '../services/agencyService.ts';
import { shiftPeriod } from '../utils/businessIntelligence.ts';
import { buildUsageNotices, findFittingPlan, projectUsage } from '../utils/usageInsights.ts';
import { sendError, workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

/** Team, invitations, post discussion, activity history, and plan usage. */
export function registerAccountRoutes(app: Express, helpers: RouteHelpers) {
  const findMember = async (workspaceId: string, id: string) => {
    const [member] = await db.select().from(workspaceMembers).where(and(eq(workspaceMembers.id, id), eq(workspaceMembers.workspaceId, workspaceId))).limit(1);
    if (!member) throw new HttpError(404, 'Team member not found.');
    return member;
  };
  /** Admins run the team, but only the owner decides who the admins are. */
  const assertMayManage = (role: CustomerRole, ...targetRoles: string[]) => {
    if (role !== 'owner' && targetRoles.includes('admin')) throw new HttpError(403, 'Only the workspace owner can add, change or remove admins.');
  };

  app.get(
    '/api/customer/team',
    workspaceRoute('view', async (req, res, workspaceId) => {
      const [members, [owner], seats] = await Promise.all([
        // Named columns only: the row also holds the invitation key.
        db
          .select({
            id: workspaceMembers.id,
            uid: workspaceMembers.uid,
            email: workspaceMembers.email,
            displayName: workspaceMembers.displayName,
            role: workspaceMembers.role,
            status: workspaceMembers.status,
            inviteExpiresAt: workspaceMembers.inviteExpiresAt,
          })
          .from(workspaceMembers)
          .where(eq(workspaceMembers.workspaceId, workspaceId))
          .orderBy(asc(workspaceMembers.createdAt)),
        db.select({ uid: users.uid, email: users.email, displayName: users.displayName }).from(workspaces).innerJoin(users, eq(users.uid, workspaces.ownerUid)).where(eq(workspaces.id, workspaceId)),
        getSeats(workspaceId),
      ]);
      res.json({
        owner: { displayName: owner.displayName, email: owner.email, isYou: owner.uid === req.user!.uid },
        members: members.map(({ uid, inviteExpiresAt, ...m }) => ({
          ...m,
          isYou: uid === req.user!.uid,
          inviteExpired: m.status === 'invited' && (!inviteExpiresAt || inviteExpiresAt <= new Date()),
        })),
        seats,
      });
    }),
  );

  app.post(
    '/api/customer/team',
    workspaceRoute('team', async (req, res, workspaceId, role) => {
      const email = assertNonEmptyString(req.body.email, 'email', { maxLen: 160 }).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Please enter a valid email address.');
      const newRole = assertEnumValue(req.body.role, 'role', INVITABLE_ROLES);
      assertMayManage(role, newRole);
      const displayName = optionalString(req.body.displayName, 'displayName', { maxLen: 80 }) ?? email.split('@')[0];
      const { member, token } = await inviteMember(workspaceId, { email, displayName, role: newRole, invitedByUid: req.user!.uid });
      await helpers.writeAudit(workspaceId, req, 'customer.team_invited', 'workspace_member', member.id, token ? `Invited ${email} as ${ROLE_LABEL[newRole]}.` : `Added ${email} as ${ROLE_LABEL[newRole]}.`);
      broadcastWorkspaceEvent({ type: 'team_updated', workspaceId, entityId: member.id, summary: `Invited ${displayName}.` });
      res.status(201).json({ memberId: member.id, inviteToken: token });
    }),
  );

  app.post(
    '/api/customer/team/:id/invite-link',
    workspaceRoute('team', async (req, res, workspaceId, role) => {
      assertMayManage(role, (await findMember(workspaceId, String(req.params.id))).role);
      const { member, token } = await renewInvite(workspaceId, String(req.params.id));
      await helpers.writeAudit(workspaceId, req, 'customer.team_invite_renewed', 'workspace_member', member.id, `Made a new invitation link for ${member.email}.`);
      res.json({ memberId: member.id, inviteToken: token });
    }),
  );

  app.patch(
    '/api/customer/team/:id',
    workspaceRoute('team', async (req, res, workspaceId, role) => {
      const newRole = assertEnumValue(req.body.role, 'role', INVITABLE_ROLES);
      const member = await findMember(workspaceId, String(req.params.id));
      assertMayManage(role, member.role, newRole);
      await changeRole(workspaceId, member.id, newRole);
      // Live updates show only what the role may see, so they start again with the new one.
      if (member.uid) for (const id of [workspaceId, ...(await listClientIds(workspaceId))]) disconnectUser(id, member.uid);
      await helpers.writeAudit(workspaceId, req, 'customer.team_role_changed', 'workspace_member', member.id, `Changed ${member.email} from ${ROLE_LABEL[toCustomerRole(member.role)]} to ${ROLE_LABEL[newRole]}.`);
      broadcastWorkspaceEvent({ type: 'team_updated', workspaceId, entityId: member.id, summary: `${member.displayName} is now ${ROLE_LABEL[newRole]}.` });
      res.json({ ok: true });
    }),
  );

  app.delete(
    '/api/customer/team/:id',
    workspaceRoute('team', async (req, res, workspaceId, role) => {
      const member = await findMember(workspaceId, String(req.params.id));
      assertMayManage(role, member.role);
      // Who leaves an agency also loses its clients.
      const left = await removeMember(workspaceId, member);
      await helpers.writeAudit(workspaceId, req, 'customer.team_removed', 'workspace_member', member.id, `Removed ${member.email} from the team.`);
      broadcastWorkspaceEvent({ type: 'team_updated', workspaceId, entityId: member.id, summary: `${member.displayName} left the team.` });
      if (member.uid) for (const id of left) disconnectUser(id, member.uid);
      res.json({ ok: true });
    }),
  );

  // No workspace check: the invitation itself decides which workspace this opens.
  app.post('/api/customer/invitations/accept', async (req: AuthRequest, res) => {
    try {
      const token = assertNonEmptyString(req.body?.token, 'token', { maxLen: 100 });
      if (req.user!.authProvider === 'google' && req.user!.email_verified !== true) throw new HttpError(403, 'Confirm your Google email address first.');
      const member = await acceptInvite(token, { uid: req.user!.uid, email: req.user!.email || '' });
      await helpers.writeAudit(member.workspaceId, req, 'customer.team_joined', 'workspace_member', member.id, `${member.email} joined as ${ROLE_LABEL[toCustomerRole(member.role)]}.`);
      broadcastWorkspaceEvent({ type: 'team_updated', workspaceId: member.workspaceId, entityId: member.id, summary: `${member.displayName} joined the team.` });
      res.json({ workspaceId: member.workspaceId });
    } catch (err) {
      sendError(res, err, 'Could not accept the invitation.');
    }
  });

  // Who did what, newest first.
  app.get(
    '/api/customer/activity',
    workspaceRoute('business', async (_req, res, workspaceId) => {
      const activity = await db
        .select({ id: auditLogs.id, actorName: auditLogs.actorName, details: auditLogs.details, createdAt: auditLogs.createdAt })
        .from(auditLogs)
        .where(and(eq(auditLogs.workspaceId, workspaceId), like(auditLogs.action, 'customer.%')))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50);
      res.json({ activity });
    }),
  );

  const findPost = async (workspaceId: string, id: string) => {
    const [post] = await db.select().from(posts).where(and(eq(posts.id, id), eq(posts.workspaceId, workspaceId))).limit(1);
    if (!post) throw new HttpError(404, 'Post not found.');
    return post;
  };

  app.get(
    '/api/customer/posts/:id/comments',
    workspaceRoute('view', async (req, res, workspaceId) => {
      const post = await findPost(workspaceId, String(req.params.id));
      const comments = await db
        .select({ id: postComments.id, authorName: postComments.authorName, body: postComments.body, clientVisible: postComments.clientVisible, createdAt: postComments.createdAt })
        .from(postComments)
        .where(eq(postComments.postId, post.id))
        .orderBy(asc(postComments.createdAt))
        .limit(200);
      res.json({ comments });
    }),
  );

  // A comment, or a request for changes: that also takes back the approval, so the post cannot go out.
  app.post(
    '/api/customer/posts/:id/comments',
    workspaceRoute(['content', 'design'], async (req, res, workspaceId, role) => {
      const clientVisible = req.body.clientVisible === true;
      const body = assertNonEmptyString(req.body.body, 'Comment', { maxLen: 1000 });
      const requestChanges = req.body.requestChanges === true;
      if (requestChanges && !roleCan(role, 'approve')) throw new HttpError(403, `Your role (${ROLE_LABEL[role]}) cannot send posts back.`);
      const post = await findPost(workspaceId, String(req.params.id));
      const authorName = req.user!.name || req.user!.email || 'Team member';
      const comment = await db.transaction(async (tx) => {
        if (requestChanges) {
          const [sentBack] = await tx
            .update(posts)
            .set({ status: 'draft', approvedAt: null })
            .where(and(eq(posts.id, post.id), eq(posts.status, post.status)))
            .returning();
          if (!sentBack || !['draft', 'pending_review', 'scheduled', 'failed'].includes(post.status) || post.externalPostId) {
            throw new HttpError(409, 'This post was already published or is being published, so it cannot be sent back.');
          }
        }
        const [row] = await tx.insert(postComments).values({ id: newId('cmt'), workspaceId, postId: post.id, authorUid: req.user!.uid, authorName, body, clientVisible }).returning();
        await recordActivity(tx, { workspaceId, type: requestChanges ? 'post.changes_requested' : 'post.commented', entityType: 'post', entityId: post.id });
        return row;
      });
      await helpers.writeAudit(
        workspaceId,
        req,
        requestChanges ? 'customer.post_changes_requested' : 'customer.post_commented',
        'post',
        post.id,
        `${requestChanges ? 'Asked for changes to' : 'Commented on'} a ${post.platform} post: "${body.slice(0, 120)}"`,
      );
      broadcastWorkspaceEvent({ type: 'post_commented', workspaceId, entityId: post.id, summary: `${authorName} commented on a post.` });
      res.status(201).json({ comment: { id: comment.id, authorName, body, clientVisible, createdAt: comment.createdAt } });
    }),
  );

  app.get(
    '/api/customer/usage',
    workspaceRoute('business', async (_req, res, workspaceId) => {
      const now = new Date();
      const period = requirePeriod(now.toISOString().slice(0, 7), now);
      const [subscription, current, seats, plans, facts] = await Promise.all([
        ensureWorkspaceSubscription(workspaceId),
        ensureMonthlyUsage(workspaceId, period.ym),
        getSeats(workspaceId),
        db.select().from(saasPlans).orderBy(asc(saasPlans.sortOrder)),
        computeBusinessFacts(workspaceId, period, now),
      ]);
      const rows = await db
        .select({ ym: workspaceUsageMonthly.periodYm, posts: workspaceUsageMonthly.postsCreated, aiCredits: workspaceUsageMonthly.aiCreditsUsed })
        .from(workspaceUsageMonthly)
        .where(and(eq(workspaceUsageMonthly.workspaceId, current.workspaceId), gte(workspaceUsageMonthly.periodYm, shiftPeriod(period.ym, -11))))
        .orderBy(desc(workspaceUsageMonthly.periodYm));
      const plan = plans.find((p) => p.id === subscription.planId) ?? plans[0];
      const posts = { used: current.postsCreated, limit: plan.maxPostsPerMonth, projection: projectUsage(current.postsCreated, period) };
      const aiCredits = { used: current.aiCreditsUsed, limit: plan.maxAiCreditsPerMonth, projection: projectUsage(current.aiCreditsUsed, period) };
      res.json({
        period: facts.period,
        planId: plan.id,
        posts,
        aiCredits,
        seats,
        months: rows,
        fit: findFittingPlan(rows, seats.used, plans.filter((p) => p.isActive), period.ym, await countClients(workspaceId)),
        notices: buildUsageNotices({ posts, aiCredits, seats, status: subscription.status, currentPeriodEnd: subscription.currentPeriodEnd, cancelsOn: subscription.cancelsOn, now }),
        // What the plan was used for, from the same records as the Business Review.
        results: facts.metrics.filter((m) => ['posts_published', 'new_leads', 'new_customers', 'revenue'].includes(m.key)),
        goals: facts.goals,
      });
    }),
  );
}
