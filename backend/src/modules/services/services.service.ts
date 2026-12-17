import { prisma } from '../../lib/prisma.js';
import {
  evaluateCandidateAvailability,
  getDateKeyInTimeZone,
  getShiftForStartTime,
  positionMatches,
  rankCandidatesForSlot,
  toUtcDateKey,
  type AvailabilityBlockRule,
  type ServiceTimeSlot,
} from './scheduling.logic.js';
import type {
  CreateServiceInput,
  UpdateServiceInput,
  ListServicesQuery,
} from './services.schemas.js';

export async function listServices(churchId: string, query: ListServicesQuery) {
  const where: {
    churchId: string;
    deletedAt: null;
    serviceTypeId?: string;
    date?: { gte?: Date; lte?: Date };
  } = { churchId, deletedAt: null };

  if (query.serviceTypeId) where.serviceTypeId = query.serviceTypeId;
  if (query.from || query.to) {
    where.date = {};
    if (query.from) where.date.gte = new Date(`${query.from}T00:00:00.000Z`);
    if (query.to) where.date.lte = new Date(`${query.to}T23:59:59.999Z`);
  }

  return prisma.service.findMany({
    where,
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    include: {
      serviceType: {
        select: { id: true, name: true, color: true, icon: true },
      },
      assignments: {
        where: { deletedAt: null },
        include: {
          user: {
            select: { id: true, name: true, email: true, position: true, avatarUrl: true },
          },
          ministry: {
            select: { id: true, name: true, color: true, icon: true },
          },
        },
      },
    },
  });
}

export async function getService(churchId: string, id: string) {
  const service = await prisma.service.findFirst({
    where: { id, churchId, deletedAt: null },
    include: {
      serviceType: true,
      assignments: {
        where: { deletedAt: null },
        include: {
          user: {
            select: { id: true, name: true, email: true, position: true, avatarUrl: true },
          },
          ministry: {
            select: { id: true, name: true, color: true, icon: true },
          },
        },
      },
    },
  });
  if (!service) {
    const err = new Error('Servicio no encontrado');
    (err as Error & { statusCode: number }).statusCode = 404;
    throw err;
  }
  return service;
}

export async function createService(churchId: string, input: CreateServiceInput) {
  const typeExists = await prisma.serviceType.findFirst({
    where: { id: input.serviceTypeId, churchId, active: true },
  });
  if (!typeExists) {
    const err = new Error('Tipo de servicio no válido');
    (err as Error & { statusCode: number }).statusCode = 400;
    throw err;
  }

  return prisma.service.create({
    data: {
      churchId,
      serviceTypeId: input.serviceTypeId,
      title: input.title ?? null,
      date: new Date(`${input.date}T12:00:00.000Z`),
      startTime: input.startTime,
      endTime: input.endTime,
      location: input.location ?? null,
      notes: input.notes ?? null,
      soundCheckTime: input.soundCheckTime ?? null,
      sceneName: input.sceneName ?? null,
      patchName: input.patchName ?? null,
      inputListCount: input.inputListCount ?? null,
      setlistUrl: input.setlistUrl ?? null,
      status: 'CONFIRMED' as const,
    },
    include: {
      serviceType: {
        select: { id: true, name: true, color: true, icon: true },
      },
    },
  });
}

export async function updateService(
  churchId: string,
  id: string,
  input: UpdateServiceInput
) {
  await getService(churchId, id);

  if (input.serviceTypeId) {
    const typeExists = await prisma.serviceType.findFirst({
      where: { id: input.serviceTypeId, churchId, active: true },
    });
    if (!typeExists) {
      const err = new Error('Tipo de servicio no válido');
      (err as Error & { statusCode: number }).statusCode = 400;
      throw err;
    }
  }

  return prisma.service.update({
    where: { id },
    data: {
      ...(input.serviceTypeId !== undefined && { serviceTypeId: input.serviceTypeId }),
      ...(input.title !== undefined && { title: input.title }),
      ...(input.date !== undefined && { date: new Date(`${input.date}T00:00:00.000Z`) }),
      ...(input.startTime !== undefined && { startTime: input.startTime }),
      ...(input.endTime !== undefined && { endTime: input.endTime }),
      ...(input.location !== undefined && { location: input.location }),
      ...(input.notes !== undefined && { notes: input.notes }),
      ...(input.soundCheckTime !== undefined && { soundCheckTime: input.soundCheckTime }),
      ...(input.sceneName !== undefined && { sceneName: input.sceneName }),
      ...(input.patchName !== undefined && { patchName: input.patchName }),
      ...(input.inputListCount !== undefined && { inputListCount: input.inputListCount }),
      ...(input.setlistUrl !== undefined && { setlistUrl: input.setlistUrl }),
    },
    include: {
      serviceType: {
        select: { id: true, name: true, color: true, icon: true },
      },
      assignments: {
        where: { deletedAt: null },
        include: {
          user: {
            select: { id: true, name: true, email: true, position: true, avatarUrl: true },
          },
          ministry: {
            select: { id: true, name: true, color: true, icon: true },
          },
        },
      },
    },
  });
}

export async function deleteService(churchId: string, id: string) {
  await getService(churchId, id);
  await prisma.service.update({
    where: { id },
    data: { deletedAt: new Date() },
  });
}

export async function updateServiceStatus(
  churchId: string,
  id: string,
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED'
) {
  await getService(churchId, id);
  return prisma.service.update({
    where: { id },
    data: { status },
  });
}
export async function listMyServices(churchId: string, userId: string) {
  return prisma.service.findMany({
    where: {
      churchId,
      deletedAt: null,
      status: { not: 'CANCELLED' },
      assignments: {
        some: { userId, deletedAt: null },
      },
    },
    include: {
      serviceType: {
        select: { id: true, name: true, color: true, icon: true },
      },
      assignments: {
        where: { deletedAt: null },
        include: {
          user: {
            select: { id: true, name: true, email: true, position: true, avatarUrl: true },
          },
          ministry: {
            select: { id: true, name: true, color: true, icon: true },
          },
        },
      },
    },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
  });
}

// ===========================================
// DISPONIBILIDAD DEL EQUIPO PARA UN SERVICIO
// ===========================================
export async function getServiceTeamAvailability(churchId: string, serviceId: string) {
  const svc = await prisma.service.findFirst({
    where: { id: serviceId, churchId, deletedAt: null },
    select: { id: true, date: true, startTime: true, endTime: true },
  });
  if (!svc) {
    const err = new Error('Servicio no encontrado');
    (err as Error & { statusCode: number }).statusCode = 404;
    throw err;
  }

  const dateKey = toUtcDateKey(svc.date);
  const dayStart = new Date(`${dateKey}T00:00:00.000Z`);
  const dayEnd = new Date(`${dateKey}T23:59:59.999Z`);
  const slot: ServiceTimeSlot = {
    id: svc.id,
    dateKey,
    startTime: svc.startTime,
    endTime: svc.endTime,
  };

  const [users, dayOffs, serviceOffs, blocks, sameDayServices] = await Promise.all([
    prisma.user.findMany({
      where: { churchId, active: true },
      select: { id: true },
    }),
    prisma.availability.findMany({
      where: { user: { churchId }, date: { gte: dayStart, lte: dayEnd }, available: false },
      select: { userId: true, date: true },
    }),
    prisma.availabilityService.findMany({
      where: { serviceId: svc.id, estado: 'NO_DISPONIBLE' },
      select: { userId: true },
    }),
    prisma.availabilityBlock.findMany({
      where: { user: { churchId } },
      select: { userId: true, desde: true, hasta: true, repite: true, motivo: true },
    }),
    prisma.service.findMany({
      where: {
        churchId,
        deletedAt: null,
        status: { not: 'CANCELLED' },
        date: { gte: dayStart, lte: dayEnd },
      },
      select: {
        id: true,
        date: true,
        startTime: true,
        endTime: true,
        assignments: {
          where: { deletedAt: null },
          select: { userId: true },
        },
      },
    }),
  ]);

  const alreadyAssignedInService = new Set<string>();
  const userSlotsByDate = new Map<string, ServiceTimeSlot[]>();

  for (const daySvc of sameDayServices) {
    const daySvcSlot: ServiceTimeSlot = {
      id: daySvc.id,
      dateKey: toUtcDateKey(daySvc.date),
      startTime: daySvc.startTime,
      endTime: daySvc.endTime,
    };
    for (const a of daySvc.assignments) {
      if (daySvc.id === svc.id) {
        alreadyAssignedInService.add(a.userId);
      }
      const key = `${a.userId}|${daySvcSlot.dateKey}`;
      const existing = userSlotsByDate.get(key) ?? [];
      existing.push(daySvcSlot);
      userSlotsByDate.set(key, existing);
    }
  }

  const unavailableDayKeys = new Set(
    dayOffs.map((d) => `${d.userId}|${toUtcDateKey(d.date)}`)
  );
  const unavailableServiceKeys = new Set(
    serviceOffs.map((s) => `${s.userId}|${svc.id}`)
  );
  const blocksByUser = new Map<string, AvailabilityBlockRule[]>();
  for (const b of blocks) {
    const list = blocksByUser.get(b.userId) ?? [];
    list.push({
      userId: b.userId,
      desde: b.desde,
      hasta: b.hasta,
      repite: b.repite,
      motivo: b.motivo,
    });
    blocksByUser.set(b.userId, list);
  }

  return users.map((u) => {
    const res = evaluateCandidateAvailability(u.id, slot, {
      alreadyAssignedInService,
      unavailableDayKeys,
      unavailableServiceKeys,
      blocksByUser,
      userSlotsByDate,
    });
    return { userId: u.id, ...res };
  });
}
// ===========================================
// SEED: Generar domingos del año
// ===========================================

const SUNDAY_SLOTS = [
  { title: 'Servicio Dominical — 1er Turno', startTime: '07:00', endTime: '09:45' },
  { title: 'Servicio Dominical — 2do Turno', startTime: '10:00', endTime: '12:45' },
];

export async function seedYearSundays(churchId: string, year: number) {
  let dominicalType = await prisma.serviceType.findFirst({
    where: { churchId, name: 'Culto Dominical', active: true },
  });

  if (!dominicalType) {
    dominicalType = await prisma.serviceType.create({
      data: {
        churchId,
        name: 'Culto Dominical',
        description: 'Cultos regulares del domingo',
        color: '#3B82F6',
        icon: 'church',
        active: true,
      },
    });
  }

  const church = await prisma.church.findUnique({
    where: { id: churchId },
    select: { timezone: true },
  });
  const timeZone = church?.timezone || 'America/Bogota';

  const sundays: Date[] = [];
  const d = new Date(Date.UTC(year, 0, 1));
  while (d.getUTCDay() !== 0) d.setUTCDate(d.getUTCDate() + 1);

  while (d.getUTCFullYear() === year) {
    sundays.push(new Date(d));
    d.setUTCDate(d.getUTCDate() + 7);
  }

  // Revisar TODOS los servicios activos del año (no solo isGenerated: true)
  const existing = await prisma.service.findMany({
    where: {
      churchId,
      deletedAt: null,
      date: {
        gte: new Date(Date.UTC(year - 1, 11, 31)),
        lt: new Date(Date.UTC(year + 1, 0, 2)),
      },
    },
    select: { date: true, startTime: true, title: true },
  });

  const existingKeys = new Set<string>();
  const existingTitleKeys = new Set<string>();

  for (const s of existing) {
    const start = s.startTime.slice(0, 5);
    const utcKey = s.date.toISOString().slice(0, 10);
    const tzKey = getDateKeyInTimeZone(s.date, timeZone);

    for (const dk of [utcKey, tzKey]) {
      existingKeys.add(`${dk}|${start}`);
      if (s.title) {
        existingTitleKeys.add(`${dk}|title:${s.title.trim().toLowerCase()}`);
      }
    }
  }

  const toCreate = sundays.flatMap((sunday) => {
    const dateKey = sunday.toISOString().slice(0, 10);
    return SUNDAY_SLOTS
      .filter(
        (slot) =>
          !existingKeys.has(`${dateKey}|${slot.startTime}`) &&
          !existingTitleKeys.has(`${dateKey}|title:${slot.title.toLowerCase()}`)
      )
      .map((slot) => ({
        churchId,
        serviceTypeId: dominicalType!.id,
        title: slot.title,
        date: new Date(`${dateKey}T12:00:00.000Z`),
        startTime: slot.startTime,
        endTime: slot.endTime,
        status: 'CONFIRMED' as const,
        isGenerated: true,
      }));
  });

  if (toCreate.length > 0) {
    await prisma.service.createMany({ data: toCreate });
  }

  return {
    year,
    sundaysCount: sundays.length,
    servicesCreated: toCreate.length,
    servicesSkipped: sundays.length * 2 - toCreate.length,
    serviceTypeId: dominicalType.id,
  };
}
// ===========================================
// AUTO-ASIGNACIÓN
// ===========================================

export interface AutoAssignCandidateOption {
  userId: string;
  userName: string;
  position: string | null;
  ministryId: string;
  ministryName: string;
  fallback: boolean;
}

export interface AssignmentProposal {
  position: string;
  userId: string;
  userName: string;
  ministryId: string;
  ministryName: string;
  fallback?: boolean;
  candidates?: AutoAssignCandidateOption[];
}

export interface UnassignedSlot {
  position: string;
  reason: string;
}

export interface ServiceProposal {
  serviceId: string;
  date: string;
  startTime: string;
  endTime: string;
  title: string | null;
  serviceTypeName: string;
  shift: 'MORNING' | 'AFTERNOON';
  assignments: AssignmentProposal[];
  unassigned: UnassignedSlot[];
  existingAssignments: number;
  note?: string;
}

export interface AutoAssignResult {
  year: number;
  month: number;
  dryRun: boolean;
  preview: ServiceProposal[];
  summary: {
    servicesProcessed: number;
    assignmentsCreated: number;
    positionsSkipped: number;
    positionsUnassigned: number;
  };
}

export interface AutoAssignCustomSlotInput {
  serviceId: string;
  position: string;
  userId: string;
  ministryId?: string | null;
}

export interface AutoAssignOptions {
  allowAnyMember?: boolean;
  slotsPerService?: number;
  customAssignments?: AutoAssignCustomSlotInput[];
  actorRole?: string;
}

function normPosText(value: string): string {
  return value.toLowerCase().split('(')[0]!.trim().replace(/\s+/g, ' ');
}

function httpError(statusCode: number, message: string): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode });
}

export async function autoAssignMonth(
  churchId: string,
  year: number,
  month: number,
  dryRun = true,
  ministryId?: string,
  actorUserId?: string,
  options: AutoAssignOptions = {}
): Promise<AutoAssignResult> {
  const allowAnyMember = options.allowAnyMember ?? true;
  const monthStart = new Date(Date.UTC(year, month, 1));
  const monthEnd = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59));

  const [
    church,
    services,
    requirements,
    users,
    existingMonthAssignments,
    historicalCounts,
    availabilities,
    availabilityServices,
    availabilityBlocks,
    targetMinistry,
  ] = await Promise.all([
    prisma.church.findUnique({
      where: { id: churchId },
      select: { timezone: true },
    }),
    prisma.service.findMany({
      where: {
        churchId,
        deletedAt: null,
        date: { gte: monthStart, lte: monthEnd },
        status: { not: 'CANCELLED' },
      },
      include: {
        serviceType: { select: { id: true, name: true } },
        assignments: {
          where: { deletedAt: null },
          include: {
            user: { select: { id: true, name: true } },
            ministry: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    }),
    prisma.positionRequirement.findMany({
      where: { churchId },
    }),
    prisma.user.findMany({
      where: { churchId, active: true },
      select: {
        id: true,
        name: true,
        ministries: {
          select: {
            ministryId: true,
            isLeader: true,
            position: true,
            ministry: { select: { id: true, name: true } },
          },
        },
      },
    }),
    prisma.assignment.findMany({
      where: {
        deletedAt: null,
        service: {
          churchId,
          deletedAt: null,
          date: { gte: monthStart, lte: monthEnd },
        },
      },
      select: {
        userId: true,
        serviceId: true,
        service: { select: { date: true, startTime: true, endTime: true } },
      },
    }),
    prisma.assignment.groupBy({
      by: ['userId'],
      where: { deletedAt: null, user: { churchId } },
      _count: { userId: true },
    }),
    prisma.availability.findMany({
      where: {
        user: { churchId },
        date: { gte: monthStart, lte: monthEnd },
        available: false,
      },
      select: { userId: true, date: true },
    }),
    prisma.availabilityService.findMany({
      where: {
        estado: 'NO_DISPONIBLE',
        service: {
          churchId,
          deletedAt: null,
          date: { gte: monthStart, lte: monthEnd },
        },
      },
      select: { userId: true, serviceId: true },
    }),
    prisma.availabilityBlock.findMany({
      where: { user: { churchId } },
      select: { userId: true, desde: true, hasta: true, repite: true, motivo: true },
    }),
    ministryId
      ? prisma.ministry.findFirst({
          where: { id: ministryId, churchId, active: true },
          select: { id: true, name: true },
        })
      : prisma.ministry.findFirst({
          where: { churchId, name: 'Sonido', active: true },
          select: { id: true, name: true },
        }),
  ]);

  if (services.length === 0) {
    return {
      year,
      month,
      dryRun,
      preview: [],
      summary: {
        servicesProcessed: 0,
        assignmentsCreated: 0,
        positionsSkipped: 0,
        positionsUnassigned: 0,
      },
    };
  }

  // Ruta directa cuando el líder edita o confirma asignaciones puntuales desde la vista previa
  if (!dryRun && options.customAssignments && options.customAssignments.length > 0) {
    const validServices = new Map(services.map((s) => [s.id, s]));
    const activeUsers = new Map(users.map((u) => [u.id, u]));

    let leaderMinistryIds: Set<string> | null = null;
    if (options.actorRole === 'LEADER' && actorUserId) {
      const led = await prisma.userMinistry.findMany({
        where: { userId: actorUserId, isLeader: true },
        select: { ministryId: true },
      });
      leaderMinistryIds = new Set(led.map((l) => l.ministryId));
      if (targetMinistry && !leaderMinistryIds.has(targetMinistry.id)) {
        throw httpError(403, 'Solo puedes auto-asignar ministerios que lideras');
      }
    }

    const validatedRows: Array<{
      serviceId: string;
      userId: string;
      position: string;
      ministryId: string | null;
      status: 'PENDING';
    }> = [];

    for (const slot of options.customAssignments) {
      if (!validServices.has(slot.serviceId)) {
        throw httpError(400, 'Uno de los servicios seleccionados no pertenece a este mes');
      }
      if (!activeUsers.has(slot.userId)) {
        throw httpError(400, 'Uno de los servidores seleccionados no está activo');
      }
      const resolvedMinistryId = slot.ministryId ?? targetMinistry?.id ?? null;
      if (leaderMinistryIds && resolvedMinistryId && !leaderMinistryIds.has(resolvedMinistryId)) {
        throw httpError(403, 'No tienes permiso para asignar en uno de los ministerios elegidos');
      }
      validatedRows.push({
        serviceId: slot.serviceId,
        userId: slot.userId,
        position: slot.position.trim(),
        ministryId: resolvedMinistryId,
        status: 'PENDING',
      });
    }

    let insertedCount = 0;
    await prisma.$transaction(async (tx) => {
      const existingInServices = await tx.assignment.findMany({
        where: {
          serviceId: { in: validatedRows.map((r) => r.serviceId) },
          deletedAt: null,
        },
        select: { serviceId: true, userId: true },
      });
      const existingPairSet = new Set(
        existingInServices.map((e) => `${e.serviceId}|${e.userId}`)
      );
      const dedupedSeen = new Set<string>();
      const filteredRows = validatedRows.filter((r) => {
        const key = `${r.serviceId}|${r.userId}`;
        if (existingPairSet.has(key) || dedupedSeen.has(key)) return false;
        dedupedSeen.add(key);
        return true;
      });

      if (filteredRows.length > 0) {
        await tx.assignment.createMany({ data: filteredRows });
        insertedCount = filteredRows.length;
        if (actorUserId) {
          await tx.auditLog.create({
            data: {
              churchId,
              userId: actorUserId,
              action: 'AUTO_ASSIGN_APPLIED',
              entity: 'Service',
              metadata: {
                year,
                month,
                ministryId: targetMinistry?.id ?? null,
                createdCount: filteredRows.length,
              },
            },
          });
        }
      }
    });

    return {
      year,
      month,
      dryRun: false,
      preview: [],
      summary: {
        servicesProcessed: services.length,
        assignmentsCreated: insertedCount,
        positionsSkipped: 0,
        positionsUnassigned: 0,
      },
    };
  }

  const timeZone = church?.timezone || 'America/Bogota';

  const requirementsMap = new Map<string, { position: string; count: number }[]>();
  for (const req of requirements) {
    const key = `${req.serviceTypeId}|${req.shift}`;
    if (!requirementsMap.has(key)) requirementsMap.set(key, []);
    requirementsMap.get(key)!.push({ position: req.position, count: req.count });
  }

  const monthlyCount = new Map<string, number>();
  const userSlotsByDate = new Map<string, ServiceTimeSlot[]>();

  for (const a of existingMonthAssignments) {
    monthlyCount.set(a.userId, (monthlyCount.get(a.userId) ?? 0) + 1);
    if (a.service) {
      const dk = getDateKeyInTimeZone(a.service.date, timeZone);
      const list = userSlotsByDate.get(`${a.userId}|${dk}`) ?? [];
      list.push({
        id: a.serviceId,
        dateKey: dk,
        startTime: a.service.startTime,
        endTime: a.service.endTime,
      });
      userSlotsByDate.set(`${a.userId}|${dk}`, list);
    }
  }

  const historicalMap = new Map(
    historicalCounts.map((h) => [h.userId, h._count.userId])
  );

  const unavailableDayKeys = new Set(
    availabilities.map((a) => `${a.userId}|${toUtcDateKey(a.date)}`)
  );
  const unavailableServiceKeys = new Set(
    availabilityServices.map((s) => `${s.userId}|${s.serviceId}`)
  );
  const blocksByUser = new Map<string, AvailabilityBlockRule[]>();
  for (const b of availabilityBlocks) {
    const list = blocksByUser.get(b.userId) ?? [];
    list.push({
      userId: b.userId,
      desde: b.desde,
      hasta: b.hasta,
      repite: b.repite,
      motivo: b.motivo,
    });
    blocksByUser.set(b.userId, list);
  }

  // Miembros del ministerio y roles definidos en Equipo
  const ministryPool = targetMinistry
    ? users.filter((u) => u.ministries.some((um) => um.ministryId === targetMinistry.id))
    : users;

  const roleStats = new Map<string, { display: string; count: number }>();
  for (const member of ministryPool) {
    const rel = targetMinistry
      ? member.ministries.find((um) => um.ministryId === targetMinistry.id)
      : member.ministries[0];
    const rawPos = rel?.position?.trim();
    if (!rawPos) continue;
    const norm = normPosText(rawPos);
    if (!norm) continue;
    const existingRole = roleStats.get(norm);
    if (existingRole) {
      existingRole.count += 1;
    } else {
      roleStats.set(norm, { display: rawPos, count: 1 });
    }
  }
  const teamRoles = Array.from(roleStats.values())
    .sort((a, b) => b.count - a.count)
    .map((r) => r.display);

  const getMemberRelation = (member: (typeof users)[number]) => {
    if (targetMinistry) {
      return member.ministries.find((um) => um.ministryId === targetMinistry.id);
    }
    return member.ministries[0];
  };

  const preview: ServiceProposal[] = [];
  let totalCreated = 0;
  let totalSkipped = 0;
  let totalUnassigned = 0;

  const mutableMonthly = new Map(monthlyCount);

  for (const service of services) {
    const dateKey = getDateKeyInTimeZone(service.date, timeZone);
    const shift = getShiftForStartTime(service.startTime);

    const exactReqs = requirementsMap.get(`${service.serviceTypeId}|${shift}`) ?? [];
    const templateReqs =
      exactReqs.length > 0
        ? exactReqs
        : shift === 'AFTERNOON'
          ? (requirementsMap.get(`${service.serviceTypeId}|MORNING`) ?? [])
          : [];

    const useDirectTeamMode =
      typeof options.slotsPerService === 'number' || templateReqs.length === 0;

    const assignments: AssignmentProposal[] = [];
    const unassigned: UnassignedSlot[] = [];
    const existingCount = service.assignments.length;
    let note: string | undefined;

    if (ministryPool.length === 0) {
      preview.push({
        serviceId: service.id,
        date: dateKey,
        startTime: service.startTime,
        endTime: service.endTime,
        title: service.title,
        serviceTypeName: service.serviceType.name,
        shift,
        assignments: [],
        unassigned: [],
        existingAssignments: existingCount,
        note: targetMinistry
          ? `Aún no hay miembros en ${targetMinistry.name}. Agrégalos en Equipo.`
          : 'Aún no hay miembros activos en Equipo.',
      });
      continue;
    }

    const alreadyAssignedUserIds = new Set(service.assignments.map((a) => a.userId));
    const serviceSlot: ServiceTimeSlot = {
      id: service.id,
      dateKey,
      startTime: service.startTime,
      endTime: service.endTime,
    };

    const slotsToFill: Array<{ position: string; flexible: boolean }> = [];

    if (useDirectTeamMode) {
      const relevantExisting = targetMinistry
        ? service.assignments.filter((a) => a.ministryId === targetMinistry.id)
        : service.assignments;

      const defaultCount = Math.max(
        1,
        Math.min(teamRoles.length || ministryPool.length, 2)
      );
      const targetTotal = options.slotsPerService ?? defaultCount;
      const needed = Math.max(0, targetTotal - relevantExisting.length);

      if (needed === 0) {
        totalSkipped += relevantExisting.length;
        preview.push({
          serviceId: service.id,
          date: dateKey,
          startTime: service.startTime,
          endTime: service.endTime,
          title: service.title,
          serviceTypeName: service.serviceType.name,
          shift,
          assignments: [],
          unassigned: [],
          existingAssignments: existingCount,
          note: 'Turnos ya cubiertos para este culto.',
        });
        continue;
      }

      const uncoveredRoles = teamRoles.filter(
        (role) => !relevantExisting.some((a) => positionMatches(role, a.position))
      );

      for (const role of uncoveredRoles) {
        if (slotsToFill.length >= needed) break;
        slotsToFill.push({ position: role, flexible: false });
      }
      while (slotsToFill.length < needed) {
        slotsToFill.push({
          position: targetMinistry?.name ?? 'Servicio',
          flexible: true,
        });
      }
    } else {
      for (const req of templateReqs) {
        const alreadyCovered = service.assignments.filter((a) =>
          positionMatches(req.position, a.position)
        ).length;
        const needed = Math.max(0, req.count - alreadyCovered);
        if (needed === 0) {
          totalSkipped++;
          continue;
        }
        for (let i = 0; i < needed; i++) {
          slotsToFill.push({ position: req.position, flexible: false });
        }
      }
    }

    for (const slotReq of slotsToFill) {
      const availabilityCtx = {
        alreadyAssignedInService: alreadyAssignedUserIds,
        unavailableDayKeys,
        unavailableServiceKeys,
        blocksByUser,
        userSlotsByDate,
      };

      const exactCandidates = slotReq.flexible
        ? []
        : rankCandidatesForSlot(users, {
            service: serviceSlot,
            requiredPosition: slotReq.position,
            targetMinistryId: targetMinistry?.id ?? null,
            ...availabilityCtx,
            monthlyCount: mutableMonthly,
            historicalCount: historicalMap,
          });

      const anyMemberCandidates =
        slotReq.flexible || allowAnyMember
          ? ministryPool
              .filter((u) => evaluateCandidateAvailability(u.id, serviceSlot, availabilityCtx).available)
              .sort((a, b) => {
                const mA = mutableMonthly.get(a.id) ?? 0;
                const mB = mutableMonthly.get(b.id) ?? 0;
                if (mA !== mB) return mA - mB;
                const hA = historicalMap.get(a.id) ?? 0;
                const hB = historicalMap.get(b.id) ?? 0;
                if (hA !== hB) return hA - hB;
                return a.name.localeCompare(b.name);
              })
          : [];

      const exactIds = new Set(exactCandidates.map((c) => c.id));
      const combinedCandidates = [
        ...exactCandidates.map((u) => ({ user: u, fallback: false })),
        ...anyMemberCandidates
          .filter((u) => !exactIds.has(u.id))
          .map((u) => ({ user: u, fallback: !slotReq.flexible })),
      ];

      const chosenEntry = combinedCandidates[0];
      if (!chosenEntry) {
        unassigned.push({
          position: slotReq.position,
          reason: 'Sin miembros disponibles para este horario/bloqueo',
        });
        totalUnassigned++;
        continue;
      }

      const chosen = chosenEntry.user;
      const rel = getMemberRelation(chosen);
      const matchedMinistry = targetMinistry ?? rel?.ministry;
      const resolvedPosition = slotReq.flexible
        ? (rel?.position?.trim() || matchedMinistry?.name || slotReq.position)
        : slotReq.position;

      const candidateOptions: AutoAssignCandidateOption[] = combinedCandidates.map((entry) => {
        const entryRel = getMemberRelation(entry.user);
        const entryMin = targetMinistry ?? entryRel?.ministry;
        return {
          userId: entry.user.id,
          userName: entry.user.name,
          position: entryRel?.position?.trim() ?? null,
          ministryId: entryMin?.id ?? '',
          ministryName: entryMin?.name ?? '',
          fallback: entry.fallback,
        };
      });

      assignments.push({
        position: resolvedPosition,
        userId: chosen.id,
        userName: chosen.name,
        ministryId: matchedMinistry?.id ?? '',
        ministryName: matchedMinistry?.name ?? '',
        fallback: chosenEntry.fallback,
        candidates: candidateOptions,
      });

      alreadyAssignedUserIds.add(chosen.id);
      mutableMonthly.set(chosen.id, (mutableMonthly.get(chosen.id) ?? 0) + 1);
      const slotList = userSlotsByDate.get(`${chosen.id}|${dateKey}`) ?? [];
      slotList.push(serviceSlot);
      userSlotsByDate.set(`${chosen.id}|${dateKey}`, slotList);
      totalCreated++;
    }

    preview.push({
      serviceId: service.id,
      date: dateKey,
      startTime: service.startTime,
      endTime: service.endTime,
      title: service.title,
      serviceTypeName: service.serviceType.name,
      shift,
      assignments,
      unassigned,
      existingAssignments: existingCount,
      ...(note ? { note } : {}),
    });
  }

  if (!dryRun) {
    const rowsToInsert = preview.flatMap((svc) =>
      svc.assignments.map((a) => ({
        serviceId: svc.serviceId,
        userId: a.userId,
        position: a.position,
        ministryId: a.ministryId || null,
        status: 'PENDING' as const,
      }))
    );

    if (rowsToInsert.length > 0) {
      await prisma.$transaction(async (tx) => {
        const existingInServices = await tx.assignment.findMany({
          where: {
            serviceId: { in: preview.map((p) => p.serviceId) },
            deletedAt: null,
          },
          select: { serviceId: true, userId: true },
        });
        const existingPairSet = new Set(
          existingInServices.map((e) => `${e.serviceId}|${e.userId}`)
        );
        const filteredRows = rowsToInsert.filter(
          (r) => !existingPairSet.has(`${r.serviceId}|${r.userId}`)
        );

        if (filteredRows.length > 0) {
          await tx.assignment.createMany({ data: filteredRows });
          if (actorUserId) {
            await tx.auditLog.create({
              data: {
                churchId,
                userId: actorUserId,
                action: 'AUTO_ASSIGN_APPLIED',
                entity: 'Service',
                metadata: {
                  year,
                  month,
                  ministryId: targetMinistry?.id ?? null,
                  createdCount: filteredRows.length,
                },
              },
            });
          }
        }
      });
    }
  }

  return {
    year,
    month,
    dryRun,
    preview,
    summary: {
      servicesProcessed: services.length,
      assignmentsCreated: totalCreated,
      positionsSkipped: totalSkipped,
      positionsUnassigned: totalUnassigned,
    },
  };
}