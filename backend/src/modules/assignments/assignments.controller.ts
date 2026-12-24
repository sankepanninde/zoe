import type { FastifyRequest, FastifyReply } from 'fastify';
import * as service from './assignments.service.js';
import {
  createAssignmentSchema,
  updateAssignmentSchema,
} from './assignments.schemas.js';
import { isAdminRole, requireManager, requireUser } from '../../lib/rbac.js';
import { prisma } from '../../lib/prisma.js';
import { isLeaderOf } from '../ministries/ministries.service.js';

export async function listHandler(
  request: FastifyRequest<{ Params: { serviceId: string } }>,
  reply: FastifyReply
) {
  const user = requireUser(request, reply);
  if (!user) return;
  const assignments = await service.listAssignments(user.churchId, request.params.serviceId);
  return reply.send({ assignments });
}

export async function createHandler(
  request: FastifyRequest<{ Params: { serviceId: string } }>,
  reply: FastifyReply
) {
  const user = requireManager(request, reply, 'No tienes permiso para asignar');
  if (!user) return;
  const input = createAssignmentSchema.parse(request.body);

  if (!isAdminRole(user.role)) {
    if (!input.ministryId || !(await isLeaderOf(user.id, input.ministryId))) {
      return reply.status(403).send({
        statusCode: 403,
        error: 'Forbidden',
        message: 'Solo puedes asignar personas en ministerios que lideras',
      });
    }
  }

  const assignment = await service.createAssignment(
    user.churchId,
    request.params.serviceId,
    input,
    user.id,
    user.role
  );
  return reply.status(201).send({ assignment });
}

export async function updateHandler(
  request: FastifyRequest<{
    Params: { serviceId: string; assignmentId: string };
  }>,
  reply: FastifyReply
) {
  const user = requireManager(request, reply, 'No tienes permiso para editar asignaciones');
  if (!user) return;
  const input = updateAssignmentSchema.parse(request.body);

  if (!isAdminRole(user.role)) {
    const existing = await prisma.assignment.findFirst({
      where: {
        id: request.params.assignmentId,
        serviceId: request.params.serviceId,
        deletedAt: null,
        service: { churchId: user.churchId, deletedAt: null },
      },
      select: { ministryId: true },
    });

    if (!existing) {
      return reply.status(404).send({
        statusCode: 404,
        error: 'Not Found',
        message: 'Asignación no encontrada',
      });
    }

    if (!existing.ministryId || !(await isLeaderOf(user.id, existing.ministryId))) {
      return reply.status(403).send({
        statusCode: 403,
        error: 'Forbidden',
        message: 'Solo puedes editar asignaciones de ministerios que lideras',
      });
    }

    if (input.ministryId !== undefined) {
      if (!input.ministryId || !(await isLeaderOf(user.id, input.ministryId))) {
        return reply.status(403).send({
          statusCode: 403,
          error: 'Forbidden',
          message: 'No puedes mover la asignación a un ministerio que no lideras',
        });
      }
    }
  }

  const assignment = await service.updateAssignment(
    user.churchId,
    request.params.serviceId,
    request.params.assignmentId,
    input,
    user.id,
    user.role
  );
  return reply.send({ assignment });
}

export async function deleteHandler(
  request: FastifyRequest<{
    Params: { serviceId: string; assignmentId: string };
  }>,
  reply: FastifyReply
) {
  const user = requireManager(request, reply, 'No tienes permiso para eliminar asignaciones');
  if (!user) return;

  if (!isAdminRole(user.role)) {
    const existing = await prisma.assignment.findFirst({
      where: {
        id: request.params.assignmentId,
        serviceId: request.params.serviceId,
        deletedAt: null,
        service: { churchId: user.churchId, deletedAt: null },
      },
      select: { ministryId: true },
    });

    if (!existing) {
      return reply.status(404).send({
        statusCode: 404,
        error: 'Not Found',
        message: 'Asignación no encontrada',
      });
    }

    if (!existing.ministryId || !(await isLeaderOf(user.id, existing.ministryId))) {
      return reply.status(403).send({
        statusCode: 403,
        error: 'Forbidden',
        message: 'Solo puedes quitar asignaciones de ministerios que lideras',
      });
    }
  }

  await service.deleteAssignment(
    user.churchId,
    request.params.serviceId,
    request.params.assignmentId,
    user.id,
    user.role
  );
  return reply.status(204).send();
}