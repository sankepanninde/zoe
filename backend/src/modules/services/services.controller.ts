import type { FastifyRequest, FastifyReply } from 'fastify';
import * as service from './services.service.js';
import {
  createServiceSchema,
  updateServiceSchema,
  listServicesQuerySchema,
  autoAssignSchema,
} from './services.schemas.js';
import { isAdminRole, requireManager, requireUser } from '../../lib/rbac.js';
import { getMinistriesUserLeads } from '../ministries/ministries.service.js';

export async function listHandler(
  request: FastifyRequest<{ Querystring: Record<string, string> }>,
  reply: FastifyReply
) {
  const user = requireUser(request, reply);
  if (!user) return;
  const query = listServicesQuerySchema.parse(request.query);
  const services = await service.listServices(user.churchId, query);
  return reply.send({ services });
}

export async function getHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const user = requireUser(request, reply);
  if (!user) return;
  const svc = await service.getService(user.churchId, request.params.id);
  return reply.send({ service: svc });
}

export async function teamAvailabilityHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const user = requireManager(request, reply);
  if (!user) return;
  const availability = await service.getServiceTeamAvailability(
    user.churchId,
    request.params.id
  );
  return reply.send({ availability });
}

export async function createHandler(request: FastifyRequest, reply: FastifyReply) {
  const user = requireManager(request, reply);
  if (!user) return;
  const input = createServiceSchema.parse(request.body);
  const svc = await service.createService(user.churchId, input);
  return reply.status(201).send({ service: svc });
}

export async function updateHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const user = requireManager(request, reply);
  if (!user) return;
  const input = updateServiceSchema.parse(request.body);
  const svc = await service.updateService(user.churchId, request.params.id, input);
  return reply.send({ service: svc });
}

export async function deleteHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const user = requireManager(request, reply);
  if (!user) return;
  await service.deleteService(user.churchId, request.params.id);
  return reply.status(204).send();
}

export async function updateStatusHandler(
  request: FastifyRequest<{ Params: { id: string }; Body: { status: string } }>,
  reply: FastifyReply
) {
  const user = requireManager(request, reply);
  if (!user) return;

  const status = request.body.status;
  if (!['PENDING', 'CONFIRMED', 'CANCELLED'].includes(status)) {
    return reply.status(400).send({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Estado inválido',
    });
  }

  const svc = await service.updateServiceStatus(
    user.churchId,
    request.params.id,
    status as 'PENDING' | 'CONFIRMED' | 'CANCELLED'
  );
  return reply.send({ service: svc });
}

export async function listMineHandler(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const user = requireUser(request, reply);
  if (!user) return;

  const services = await service.listMyServices(user.churchId, user.id);
  return reply.send({ services });
}

export async function seedYearHandler(
  request: FastifyRequest<{ Body: { year?: number } }>,
  reply: FastifyReply
) {
  const user = requireManager(request, reply);
  if (!user) return;

  const rawYear = Number(request.body?.year ?? new Date().getFullYear());
  const year = Number.isFinite(rawYear)
    ? Math.min(2100, Math.max(2024, Math.trunc(rawYear)))
    : new Date().getFullYear();
  const result = await service.seedYearSundays(user.churchId, year);
  return reply.send(result);
}

export async function autoAssignHandler(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const user = requireManager(request, reply);
  if (!user) return;

  const input = autoAssignSchema.parse(request.body);
  let targetMinistryId = input.ministryId;

  if (!isAdminRole(user.role)) {
    const ledIds = await getMinistriesUserLeads(user.id);
    if (ledIds.length === 0) {
      return reply.status(403).send({
        statusCode: 403,
        error: 'Forbidden',
        message: 'No lideras ningún ministerio para auto-asignar',
      });
    }
    if (targetMinistryId) {
      if (!ledIds.includes(targetMinistryId)) {
        return reply.status(403).send({
          statusCode: 403,
          error: 'Forbidden',
          message: 'Solo puedes auto-asignar ministerios que lideras',
        });
      }
    } else {
      targetMinistryId = ledIds[0];
    }
  }

  const result = await service.autoAssignMonth(
    user.churchId,
    input.year,
    input.month,
    input.dryRun,
    targetMinistryId,
    user.id,
    {
      allowAnyMember: input.allowAnyMember,
      slotsPerService: input.slotsPerService,
      customAssignments: input.customAssignments,
      actorRole: user.role,
    }
  );
  return reply.send(result);
}