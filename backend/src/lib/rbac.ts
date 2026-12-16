import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthUser } from '../middlewares/auth.js';

const ADMIN_ROLES = new Set<string>(['ADMIN', 'DEV']);
const MANAGER_ROLES = new Set<string>(['ADMIN', 'DEV', 'LEADER']);

export function isAdminRole(role?: string | null): boolean {
  return !!role && ADMIN_ROLES.has(role);
}

export function isManagerRole(role?: string | null): boolean {
  return !!role && MANAGER_ROLES.has(role);
}

export function requireUser(request: FastifyRequest, reply: FastifyReply): AuthUser | null {
  if (!request.user) {
    reply.status(401).send({ code: 'UNAUTHORIZED', message: 'No autenticado' });
    return null;
  }
  return request.user;
}

export function requireAdmin(
  request: FastifyRequest,
  reply: FastifyReply,
  message = 'Solo administradores pueden realizar esta acción'
): AuthUser | null {
  const user = requireUser(request, reply);
  if (!user) return null;
  if (!isAdminRole(user.role)) {
    reply.status(403).send({ code: 'FORBIDDEN', message });
    return null;
  }
  return user;
}

export function requireManager(
  request: FastifyRequest,
  reply: FastifyReply,
  message = 'No tienes permiso para esta acción'
): AuthUser | null {
  const user = requireUser(request, reply);
  if (!user) return null;
  if (!isManagerRole(user.role)) {
    reply.status(403).send({ code: 'FORBIDDEN', message });
    return null;
  }
  return user;
}