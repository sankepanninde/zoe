import type { FastifyRequest, FastifyReply } from 'fastify';
import * as service from './position-requirements.service.js';
import {
  createPositionRequirementSchema,
  updatePositionRequirementSchema,
  bulkUpsertRequirementsSchema,
} from './position-requirements.schemas.js';
import { requireManager as rbacRequireManager, requireUser } from '../../lib/rbac.js';

function requireManager(request: FastifyRequest, reply: FastifyReply) {
  return rbacRequireManager(
    request,
    reply,
    'Solo administradores o líderes pueden gestionar requisitos'
  );
}

// ===========================================
// HANDLERS
// ===========================================

export async function listHandler(
  request: FastifyRequest<{ Querystring: { serviceTypeId?: string } }>,
  reply: FastifyReply
) {
  const user = requireUser(request, reply);
  if (!user) return;

  const requirements = await service.listRequirements(
    user.churchId,
    request.query.serviceTypeId
  );
  return reply.send({ requirements });
}

export async function createHandler(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const user = requireManager(request, reply);
  if (!user) return;

  const input = createPositionRequirementSchema.parse(request.body);
  const requirement = await service.createRequirement(user.churchId, input);
  return reply.status(201).send({ requirement });
}

export async function updateHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const user = requireManager(request, reply);
  if (!user) return;

  const input = updatePositionRequirementSchema.parse(request.body);
  const requirement = await service.updateRequirement(
    user.churchId,
    request.params.id,
    input
  );
  return reply.send({ requirement });
}

export async function deleteHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const user = requireManager(request, reply);
  if (!user) return;

  await service.deleteRequirement(user.churchId, request.params.id);
  return reply.status(204).send();
}

export async function bulkUpsertHandler(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const user = requireManager(request, reply);
  if (!user) return;

  const input = bulkUpsertRequirementsSchema.parse(request.body);
  const requirements = await service.bulkUpsertRequirements(
    user.churchId,
    input
  );
  return reply.send({ requirements });
}