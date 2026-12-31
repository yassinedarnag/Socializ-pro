import type { Express } from 'express';
import { getLeadAlertState, turnOffLeadAlerts, turnOnLeadAlerts } from '../services/leadAlertService.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

/** Email alerts for new leads. Everyone changes only their own. */
export function registerLeadAlertRoutes(app: Express, helpers: RouteHelpers) {
  app.get(
    '/api/customer/lead-alerts',
    workspaceRoute('leads', async (req, res, workspaceId) => {
      res.json(await getLeadAlertState(workspaceId, req.user!.uid));
    }),
  );
  app.put(
    '/api/customer/lead-alerts',
    workspaceRoute('leads', async (req, res, workspaceId) => {
      if (typeof req.body.on !== 'boolean') return res.status(400).json({ error: 'Choose on or off.' });
      const uid = req.user!.uid;
      const on: boolean = req.body.on;
      await (on ? turnOnLeadAlerts : turnOffLeadAlerts)(workspaceId, uid);
      await helpers.writeAudit(workspaceId, req, on ? 'customer.lead_alerts_on' : 'customer.lead_alerts_off', 'lead_alert', workspaceId, `Turned their own new-lead emails ${on ? 'on' : 'off'}.`);
      return res.json(await getLeadAlertState(workspaceId, uid));
    }),
  );
}
