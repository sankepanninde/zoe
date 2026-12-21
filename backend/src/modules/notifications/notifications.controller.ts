import type { FastifyReply, FastifyRequest } from 'fastify';
import { requireUser } from '../../lib/rbac.js';
import * as service from './notifications.service.js';

export async function listHandler(request: FastifyRequest, reply: FastifyReply) {
  const user = requireUser(request, reply);
  if (!user) return;
  const data = await service.listUserNotifications(user.churchId, user.id);
  return reply.send(data);
}

export async function markReadHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const user = requireUser(request, reply);
  if (!user) return;
  const data = await service.markNotificationRead(user.churchId, user.id, request.params.id);
  return reply.send(data);
}

export async function markAllReadHandler(request: FastifyRequest, reply: FastifyReply) {
  const user = requireUser(request, reply);
  if (!user) return;
  const data = await service.markAllNotificationsRead(user.churchId, user.id);
  return reply.send(data);
}

export async function clearReadHandler(request: FastifyRequest, reply: FastifyReply) {
  const user = requireUser(request, reply);
  if (!user) return;
  const data = await service.clearReadNotifications(user.churchId, user.id);
  return reply.send(data);
}