import type { Express } from 'express';
import { explainForecast, getForecast } from '../services/forecastService.ts';
import { listUndecided } from '../services/websiteService.ts';
import { workspaceRoute } from './workspaceGuards.ts';

/** Growth forecasting: reads the shared records, changes nothing. */
export function registerForecastRoutes(app: Express) {
  app.get(
    '/api/customer/forecast',
    workspaceRoute('business', async (_req, res, workspaceId) => {
      const { findings, ...data } = await getForecast(workspaceId);
      res.json({ ...data, suggestions: await listUndecided(workspaceId, findings) });
    }),
  );
  app.post(
    '/api/customer/forecast/explain',
    workspaceRoute('results', async (_req, res, workspaceId) => {
      res.json(await explainForecast(workspaceId));
    }, { paid: true }),
  );
}
