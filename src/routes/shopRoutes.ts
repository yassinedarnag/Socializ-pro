import type { Express } from 'express';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { assertBoolean, assertNonEmptyString } from '../middleware/validate.ts';
import { requirePeriod } from '../services/businessIntelligenceService.ts';
import { checkOrders, explainShop, getShop, importOrders, undoImport } from '../services/shopService.ts';
import { listUndecided } from '../services/websiteService.ts';
import { MAX_ORDERS, parseOrders } from '../utils/orderFile.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

export const IMPORT_BATCH = 500;

/** Online shop orders for customers. */
export function registerShopRoutes(app: Express, helpers: RouteHelpers) {
  const changed = (workspaceId: string, entityId: string, summary: string) => broadcastWorkspaceEvent({ type: 'shop_updated', workspaceId, entityId, summary });
  const readShop = (value: unknown) => assertNonEmptyString(value, 'Shop name', { maxLen: 40 }).replace(/\s+/g, ' ');
  const readMonth = (value: unknown) => requirePeriod(String(value || new Date().toISOString().slice(0, 7))).ym;

  app.get(
    '/api/customer/shop',
    workspaceRoute('business', async (req, res, workspaceId) => {
      const { advice, ...data } = await getShop(workspaceId, readMonth(req.query.month));
      res.json({ ...data, suggestions: await listUndecided(workspaceId, advice) });
    }),
  );
  app.post(
    '/api/customer/shop/explain',
    workspaceRoute('results', async (req, res, workspaceId) => {
      res.json(await explainShop(workspaceId, readMonth(req.body.month)));
    }, { paid: true }),
  );
  app.post(
    '/api/customer/shop/check',
    workspaceRoute('results', async (req, res, workspaceId) => {
      res.json(await checkOrders(workspaceId, readShop(req.body.shop), parseOrders(req.body.orders, MAX_ORDERS)));
    }, { paid: true }),
  );
  // A file arrives in parts. The browser makes the id, so a repeated part belongs to the same import.
  app.post(
    '/api/customer/shop/imports',
    workspaceRoute('results', async (req, res, workspaceId) => {
      const importId = String(req.body.importId ?? '');
      if (!/^imp-[a-f0-9-]{36}$/.test(importId)) throw new HttpError(400, 'Invalid import.');
      const fileName = String(req.body.fileName ?? '').trim().slice(0, 120);
      const last = assertBoolean(req.body.last, 'last');
      const result = await importOrders(workspaceId, {
        importId,
        shop: readShop(req.body.shop),
        fileName,
        orders: parseOrders(req.body.orders, IMPORT_BATCH),
        addBuyers: assertBoolean(req.body.addBuyers, 'addBuyers'),
        linkEntered: assertBoolean(req.body.linkEntered, 'linkEntered'),
      });
      if (last) {
        await helpers.writeAudit(workspaceId, req, 'customer.orders_imported', 'shop_import', importId, `Imported ${result.ordersAdded} orders from "${fileName}": ${result.buyersAdded} new customers, ${result.ordersKnown} orders already here.`);
        changed(workspaceId, importId, `${result.ordersAdded} orders were imported.`);
      }
      res.status(201).json(result);
    }, { paid: true }),
  );
  app.post(
    '/api/customer/shop/imports/:id/undo',
    workspaceRoute('results', async (req, res, workspaceId) => {
      const id = String(req.params.id);
      const result = await undoImport(workspaceId, id);
      await helpers.writeAudit(workspaceId, req, 'customer.import_undone', 'shop_import', id, `Undid the import of "${result.fileName}": ${result.ordersRemoved} orders and ${result.peopleRemoved} customers removed.`);
      changed(workspaceId, id, 'An import was undone.');
      res.json(result);
    }),
  );
}
