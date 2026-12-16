import type { FastifyRequest, FastifyReply } from 'fastify';
import * as service from './assignments.service.js';
import {
  createAssignmentSchema,
  updateAssignmentSchema,
} from './assignments.schemas.js';
import { requireManager, requireUser } from '../../lib/rbac.js';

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

  await service.deleteAssignment(
    user.churchId,
    request.params.serviceId,
    request.params.assignmentId,
    user.id,
    user.role
  );
  return reply.status(204).send();
}