import type { Express } from 'express';
import { getHome } from '../services/homeService.ts';
import { getLeadBoard } from '../services/leadBoardService.ts';
import { workspaceRoute } from './workspaceGuards.ts';

/** The pages people open first. Tasks depend on what the person's role may do. */
export function registerHomeRoutes(app: Express) {
  app.get(
    '/api/customer/home',
    workspaceRoute('view', async (_req, res, workspaceId, role) => {
      res.json(await getHome(workspaceId, role));
    }),
  );

  app.get(
    '/api/customer/leads/board',
    workspaceRoute('business', async (req, res, workspaceId) => {
      const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 100) : '';
      // The export needs everyone, the board only what fits on a page.
      res.json(await getLeadBoard(workspaceId, { search, limit: req.query.all === '1' ? 100_000 : 100 }));
    }),
  );
}
