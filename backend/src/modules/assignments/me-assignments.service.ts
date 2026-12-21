import { prisma } from '../../lib/prisma.js';
import { AuthError } from '../auth/auth.service.js';
import { sendReplacementRequestEmail } from '../../lib/email.js';
import { pruneOldNotifications } from '../notifications/notifications.service.js';

function todayKeyInTimeZone(timeZone = 'America/Bogota'): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatDateShortEs(date: Date): string {
  return new Intl.DateTimeFormat('es-CO', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(date);
}

// ===========================================
// GET /me/services
// ===========================================
export async function getMyServices(userId: string, query: { desde: string; hasta: string }) {
  const start = new Date(`${query.desde}T00:00:00.000Z`);
  const end = new Date(`${query.hasta}T23:59:59.999Z`);

  const assignments = await prisma.assignment.findMany({
    where: {
      userId,
      deletedAt: null,
      service: {
        deletedAt: null,
        date: { gte: start, lte: end },
      },
    },
    include: {
      service: {
        include: {
          serviceType: true,
        },
      },
      ministry: true,
    },
    orderBy: {
      service: { date: 'asc' },
    },
  });

  return assignments.map((a) => ({
    serviceId: a.serviceId,
    date: a.service.date.toISOString().slice(0, 10),
    startTime: a.service.startTime,
    soundCheckTime: a.service.soundCheckTime,
    serviceType: a.service.serviceType.name,
    ministry: a.ministry?.name ?? null,
    assignment: {
      id: a.id,
      position: a.position,
      status: a.status,
    },
  }));
}

// ===========================================
// PATCH /me/assignments/:id (Confirmar)
// ===========================================
export async function confirmAssignment(userId: string, assignmentId: string) {
  const assignment = await prisma.assignment.findFirst({
    where: { id: assignmentId, userId, deletedAt: null },
    include: {
      service: {
        include: { church: { select: { timezone: true } } },
      },
    },
  });

  if (!assignment) {
    throw new AuthError('Turno no encontrado', 404);
  }

  const serviceDay = assignment.service.date.toISOString().slice(0, 10);
  const todayDay = todayKeyInTimeZone(assignment.service.church.timezone);
  if (serviceDay < todayDay) {
    throw new AuthError('No se puede confirmar un turno que ya pasó', 409);
  }

  if (assignment.status === 'CONFIRMED') {
    return { success: true, message: 'El turno ya estaba confirmado' };
  }

  await prisma.assignment.update({
    where: { id: assignmentId },
    data: {
      status: 'CONFIRMED',
      confirmedAt: new Date(),
    },
  });

  return { success: true };
}

// ===========================================
// POST /me/assignments/:id/replacement-requests
// ===========================================
export async function requestReplacement(userId: string, assignmentId: string, reason: string) {
  const assignment = await prisma.assignment.findFirst({
    where: { id: assignmentId, userId, deletedAt: null },
    include: {
      user: { select: { id: true, name: true } },
      service: {
        include: {
          church: { select: { name: true, timezone: true } },
          serviceType: { select: { name: true } },
        },
      },
      ministry: true,
    },
  });

  if (!assignment) {
    throw new AuthError('Turno no encontrado', 404);
  }

  const serviceDay = assignment.service.date.toISOString().slice(0, 10);
  const todayDay = todayKeyInTimeZone(assignment.service.church.timezone);
  if (serviceDay < todayDay) {
    throw new AuthError('No se puede pedir reemplazo para un turno que ya pasó', 409);
  }

  if (assignment.status === 'REJECTED') {
    throw new AuthError('Ya solicitaste un reemplazo para este turno', 409);
  }

  const cleanReason = reason.trim();
  const churchId = assignment.service.churchId;

  // Buscar líderes del ministerio correspondiente y admins de la iglesia
  // Prioridad para reemplazos: SOLO LÍDERES (no ADMIN, salvo que no exista ningún líder)
  let recipients: Array<{ id: string; name: string; email: string }> = [];

  if (assignment.ministryId) {
    // 1. Líderes marcados explícitamente en ese ministerio (isLeader: true)
    recipients = await prisma.user.findMany({
      where: {
        churchId,
        active: true,
        id: { not: userId },
        role: { not: 'ADMIN' },
        ministries: { some: { ministryId: assignment.ministryId, isLeader: true } },
      },
      select: { id: true, name: true, email: true },
    });

    // 2. Si nadie tiene el check "Es líder", buscar rol LEADER dentro de ese ministerio
    if (recipients.length === 0) {
      recipients = await prisma.user.findMany({
        where: {
          churchId,
          active: true,
          id: { not: userId },
          role: 'LEADER',
          ministries: { some: { ministryId: assignment.ministryId } },
        },
        select: { id: true, name: true, email: true },
      });
    }
  }

  // 3. Respaldo: cualquier usuario con rol LEADER en la iglesia
  if (recipients.length === 0) {
    recipients = await prisma.user.findMany({
      where: {
        churchId,
        active: true,
        id: { not: userId },
        role: 'LEADER',
      },
      select: { id: true, name: true, email: true },
    });
  }

  // 4. Último respaldo solo si la iglesia NO tiene ningún LEADER creado
  if (recipients.length === 0) {
    recipients = await prisma.user.findMany({
      where: {
        churchId,
        active: true,
        id: { not: userId },
        role: { in: ['ADMIN', 'DEV'] },
      },
      select: { id: true, name: true, email: true },
    });
  }

  const dateLabel = formatDateShortEs(assignment.service.date);
  const title = `${assignment.user.name} solicitó reemplazo`.slice(0, 180);
  const message = `${assignment.position}${assignment.ministry ? ` (${assignment.ministry.name})` : ''} · ${dateLabel} ${assignment.service.startTime} — Motivo: ${cleanReason}`;
  const link = `/calendar?serviceId=${assignment.serviceId}&date=${serviceDay}`.slice(0, 180);

  await prisma.$transaction(async (tx) => {
    await tx.assignment.update({
      where: { id: assignmentId },
      data: {
        status: 'REJECTED',
        notes: cleanReason.slice(0, 190),
      },
    });
    pruneOldNotifications(churchId).catch(() => {});

    await tx.auditLog.create({
      data: {
        churchId,
        userId,
        action: 'REPLACEMENT_REQUESTED',
        entity: 'Assignment',
        entityId: assignmentId,
        metadata: {
          reason: cleanReason,
          serviceId: assignment.serviceId,
          ministryId: assignment.ministryId,
          position: assignment.position,
        },
      },
    });

    if (recipients.length > 0) {
      await tx.notification.createMany({
        data: recipients.map((r) => ({
          churchId,
          userId: r.id,
          type: 'REPLACEMENT_REQUESTED',
          title,
          message,
          link,
          metadata: {
            serviceId: assignment.serviceId,
            assignmentId,
            ministryId: assignment.ministryId,
            requesterId: userId,
            requesterName: assignment.user.name,
            position: assignment.position,
            reason: cleanReason,
            date: serviceDay,
            startTime: assignment.service.startTime,
          },
        })),
      });
    }
  }); // <-- aquí cierra prisma.$transaction

  // Limpia notificaciones viejas en segundo plano después de guardar
  pruneOldNotifications(churchId).catch(() => {});

  // Correo opcional en segundo plano (si Brevo está configurado)
  for (const leader of recipients) {
    sendReplacementRequestEmail({
      to: leader.email,
      leaderName: leader.name,
      requesterName: assignment.user.name,
      churchName: assignment.service.church.name,
      ministryName: assignment.ministry?.name ?? 'Equipo',
      serviceTitle: assignment.service.title || assignment.service.serviceType.name,
      serviceDate: assignment.service.date,
      startTime: assignment.service.startTime,
      position: assignment.position,
      reason: cleanReason,
      serviceId: assignment.serviceId,
    }).catch((err) => {
      console.error('[replacement] Error enviando correo al líder:', err);
    });
  }

  return { success: true, message: 'Solicitud de reemplazo enviada al líder' };
}