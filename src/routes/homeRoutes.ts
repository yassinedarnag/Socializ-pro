import type { Express } from 'express';
import { getHome } from '../services/homeService.ts';
import { workspaceRoute } from './workspaceGuards.ts';

/** The home page of the customer dashboard. Tasks depend on what the person's role may do. */
export function registerHomeRoutes(app: Express) {
  app.get(
    '/api/customer/home',
    workspaceRoute('view', async (_req, res, workspaceId, role) => {
      res.json(await getHome(workspaceId, role));
    }),
  );
}
