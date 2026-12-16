import { prisma } from '../../lib/prisma.js';
import { sendAssignmentEmail } from '../../lib/email.js';
import { isAdminRole } from '../../lib/rbac.js';
import type {
  CreateAssignmentInput,
  UpdateAssignmentInput,
} from './assignments.schemas.js';

async function getLedMinistryIds(userId: string): Promise<Set<string>> {
  const rows = await prisma.userMinistry.findMany({
    where: { userId, isLeader: true },
    select: { ministryId: true },
  });
  return new Set(rows.map((r) => r.ministryId));
}

export async function listAssignments(churchId: string, serviceId: string) {
  const service = await prisma.service.findFirst({
    where: { id: serviceId, churchId, deletedAt: null },
    select: { id: true },
  });
  if (!service) {
    const err = new Error('Servicio no encontrado');
    (err as Error & { statusCode: number }).statusCode = 404;
    throw err;
  }

  return prisma.assignment.findMany({
    where: { serviceId, deletedAt: null },
    include: {
      user: {
        select: { id: true, name: true, email: true, position: true },
      },
      ministry: {
        select: { id: true, name: true, color: true, icon: true },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
}

export async function createAssignment(
  churchId: string,
  serviceId: string,
  input: CreateAssignmentInput,
  actorUserId?: string,
  actorRole?: string
) {
  const service = await prisma.service.findFirst({
    where: { id: serviceId, churchId, deletedAt: null },
    include: {
      church: { select: { name: true } },
    },
  });
  if (!service) {
    const err = new Error('Servicio no encontrado');
    (err as Error & { statusCode: number }).statusCode = 404;
    throw err;
  }

  const targetUser = await prisma.user.findFirst({
    where: { id: input.userId, churchId, active: true },
    select: { id: true, name: true, email: true },
  });
  if (!targetUser) {
    const err = new Error('Usuario no válido');
    (err as Error & { statusCode: number }).statusCode = 400;
    throw err;
  }

  const exists = await prisma.assignment.findFirst({
    where: { serviceId, userId: input.userId, deletedAt: null },
    select: { id: true },
  });
  if (exists) {
    const err = new Error('El usuario ya está asignado a este servicio');
    (err as Error & { statusCode: number }).statusCode = 409;
    throw err;
  }

  if (actorUserId && !isAdminRole(actorRole)) {
    const ledIds = await getLedMinistryIds(actorUserId);
    if (!input.ministryId || !ledIds.has(input.ministryId)) {
      const err = new Error('Solo puedes asignar dentro de los ministerios que lideras');
      (err as Error & { statusCode: number }).statusCode = 403;
      throw err;
    }

    const belongs = await prisma.userMinistry.findFirst({
      where: { userId: input.userId, ministryId: input.ministryId },
      select: { id: true },
    });
    if (!belongs) {
      const err = new Error('La persona seleccionada no pertenece a ese ministerio');
      (err as Error & { statusCode: number }).statusCode = 400;
      throw err;
    }
  }

  if (input.ministryId) {
    const ministry = await prisma.ministry.findFirst({
      where: { id: input.ministryId, churchId, active: true },
      select: { id: true },
    });
    if (!ministry) {
      const err = new Error('Ministerio no válido');
      (err as Error & { statusCode: number }).statusCode = 400;
      throw err;
    }
  }

  const assignment = await prisma.assignment.create({
    data: {
      serviceId,
      userId: input.userId,
      position: input.position,
      ministryId: input.ministryId ?? null,
      notes: input.notes ?? null,
    },
    include: {
      user: {
        select: { id: true, name: true, email: true, position: true },
      },
      ministry: {
        select: { id: true, name: true, color: true, icon: true },
      },
    },
  });

  if (actorUserId) {
    prisma.auditLog
      .create({
        data: {
          churchId,
          userId: actorUserId,
          action: 'ASSIGNMENT_CREATED',
          entity: 'Assignment',
          entityId: assignment.id,
          metadata: { serviceId, targetUserId: input.userId, position: input.position },
        },
      })
      .catch(() => {});
  }

  sendAssignmentEmail({
    to: targetUser.email,
    userName: targetUser.name,
    churchName: service.church.name,
    serviceTitle: service.title ?? 'Servicio Dominical',
    serviceDate: service.date,
    startTime: service.startTime,
    endTime: service.endTime,
    position: input.position,
  }).catch((err) => {
    console.error('[assignments] Error al enviar email:', err);
  });

  return assignment;
}

export async function updateAssignment(
  churchId: string,
  serviceId: string,
  assignmentId: string,
  input: UpdateAssignmentInput,
  actorUserId?: string,
  actorRole?: string
) {
  const service = await prisma.service.findFirst({
    where: { id: serviceId, churchId, deletedAt: null },
    select: { id: true },
  });
  if (!service) {
    const err = new Error('Servicio no encontrado');
    (err as Error & { statusCode: number }).statusCode = 404;
    throw err;
  }

  const assignment = await prisma.assignment.findFirst({
    where: { id: assignmentId, serviceId, deletedAt: null },
    select: { id: true, ministryId: true },
  });
  if (!assignment) {
    const err = new Error('Asignación no encontrada');
    (err as Error & { statusCode: number }).statusCode = 404;
    throw err;
  }

  if (actorUserId && !isAdminRole(actorRole)) {
    const ledIds = await getLedMinistryIds(actorUserId);
    if (!assignment.ministryId || !ledIds.has(assignment.ministryId)) {
      const err = new Error('Solo puedes editar asignaciones de los ministerios que lideras');
      (err as Error & { statusCode: number }).statusCode = 403;
      throw err;
    }
    if (input.ministryId !== undefined && (!input.ministryId || !ledIds.has(input.ministryId))) {
      const err = new Error('No puedes mover esta asignación fuera de tu ministerio');
      (err as Error & { statusCode: number }).statusCode = 403;
      throw err;
    }
  }

  if (input.ministryId) {
    const ministry = await prisma.ministry.findFirst({
      where: { id: input.ministryId, churchId, active: true },
      select: { id: true },
    });
    if (!ministry) {
      const err = new Error('Ministerio no válido');
      (err as Error & { statusCode: number }).statusCode = 400;
      throw err;
    }
  }

  const updated = await prisma.assignment.update({
    where: { id: assignmentId },
    data: {
      ...(input.position !== undefined && { position: input.position }),
      ...(input.ministryId !== undefined && { ministryId: input.ministryId }),
      ...(input.notes !== undefined && { notes: input.notes }),
      ...(input.status !== undefined && {
        status: input.status,
        ...(input.status === 'CONFIRMED' && { confirmedAt: new Date() }),
      }),
    },
    include: {
      user: {
        select: { id: true, name: true, email: true, position: true },
      },
      ministry: {
        select: { id: true, name: true, color: true, icon: true },
      },
    },
  });

  if (actorUserId) {
    prisma.auditLog
      .create({
        data: {
          churchId,
          userId: actorUserId,
          action: 'ASSIGNMENT_UPDATED',
          entity: 'Assignment',
          entityId: assignmentId,
          metadata: { serviceId, ...input },
        },
      })
      .catch(() => {});
  }

  return updated;
}

export async function deleteAssignment(
  churchId: string,
  serviceId: string,
  assignmentId: string,
  actorUserId?: string,
  actorRole?: string
) {
  const service = await prisma.service.findFirst({
    where: { id: serviceId, churchId, deletedAt: null },
    select: { id: true },
  });
  if (!service) {
    const err = new Error('Servicio no encontrado');
    (err as Error & { statusCode: number }).statusCode = 404;
    throw err;
  }

  if (actorUserId && !isAdminRole(actorRole)) {
    const existing = await prisma.assignment.findFirst({
      where: { id: assignmentId, serviceId, deletedAt: null },
      select: { id: true, ministryId: true },
    });
    if (!existing) {
      const err = new Error('Asignación no encontrada');
      (err as Error & { statusCode: number }).statusCode = 404;
      throw err;
    }
    const ledIds = await getLedMinistryIds(actorUserId);
    if (!existing.ministryId || !ledIds.has(existing.ministryId)) {
      const err = new Error('Solo puedes quitar asignaciones de los ministerios que lideras');
      (err as Error & { statusCode: number }).statusCode = 403;
      throw err;
    }
  }

  const res = await prisma.assignment.deleteMany({
    where: { id: assignmentId, serviceId },
  });
  if (res.count === 0) {
    const err = new Error('Asignación no encontrada');
    (err as Error & { statusCode: number }).statusCode = 404;
    throw err;
  }

  if (actorUserId) {
    prisma.auditLog
      .create({
        data: {
          churchId,
          userId: actorUserId,
          action: 'ASSIGNMENT_DELETED',
          entity: 'Assignment',
          entityId: assignmentId,
          metadata: { serviceId },
        },
      })
      .catch(() => {});
  }
}