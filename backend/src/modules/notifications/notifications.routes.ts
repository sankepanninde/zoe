import type { FastifyInstance } from 'fastify';
import { authMiddleware } from '../../middlewares/auth.js';
import * as controller from './notifications.controller.js';

export async function notificationsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authMiddleware);

  app.get('/', controller.listHandler);
  app.patch('/:id/read', controller.markReadHandler);
  app.post('/read-all', controller.markAllReadHandler);
  app.delete('/read', controller.clearReadHandler);
}