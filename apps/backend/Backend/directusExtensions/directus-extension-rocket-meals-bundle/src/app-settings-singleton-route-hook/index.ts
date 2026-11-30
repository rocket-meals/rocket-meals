import { defineHook } from '@directus/extensions-sdk';
import { APP_SETTINGS_COLLECTION, AppSettingsSingletonRoute, SERVER_ROW_FILTER } from './AppSettingsSingletonRoute';

const ROUTE = `/items/${APP_SETTINGS_COLLECTION}`;

/** See AppSettingsSingletonRoute: answers the former singleton requests with the row of the server. */
export default defineHook(({ init }, { services }) => {
  const { ItemsService } = services;

  const getServerRow = async (service: any, query: Record<string, any>) => {
    const rows = await service.readByQuery(AppSettingsSingletonRoute.buildServerRowQuery(query));
    return rows[0] ?? null;
  };

  init('routes.before', (meta: Record<string, any>) => {
    const app = meta.app;
    app.get(ROUTE, async (req: any, res: any, next: any) => {
      if (!AppSettingsSingletonRoute.isTenantCollection(req.schema) || !AppSettingsSingletonRoute.isSingletonRead(req.query)) {
        return next();
      }
      try {
        const service = new ItemsService(APP_SETTINGS_COLLECTION, { accountability: req.accountability, schema: req.schema });
        res.json({ data: await getServerRow(service, req.sanitizedQuery) });
      } catch (error) {
        next(error);
      }
    });

    app.patch(ROUTE, async (req: any, res: any, next: any) => {
      if (!AppSettingsSingletonRoute.isTenantCollection(req.schema) || !AppSettingsSingletonRoute.isSingletonUpdate(req.query, req.body)) {
        return next();
      }
      try {
        const service = new ItemsService(APP_SETTINGS_COLLECTION, { accountability: req.accountability, schema: req.schema });
        // The id is looked up without the permissions of the caller, the update itself checks them
        const adminService = new ItemsService(APP_SETTINGS_COLLECTION, { schema: req.schema });
        const serverRow = (await adminService.readByQuery({ fields: ['id'], filter: SERVER_ROW_FILTER, limit: 1 }))[0];
        const id = serverRow ? await service.updateOne(serverRow.id, req.body) : await service.createOne(req.body);
        res.json({ data: await service.readOne(id, req.sanitizedQuery ?? {}) });
      } catch (error) {
        next(error);
      }
    });
  });
});
