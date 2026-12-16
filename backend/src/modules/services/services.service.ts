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

interface AssignmentProposal {
  position: string;
  userId: string;
  userName: string;
  ministryId: string;
  ministryName: string;
  fallback?: boolean;
}

interface UnassignedSlot {
  position: string;
  reason: string;
}

interface ServiceProposal {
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

interface AutoAssignResult {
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

export async function autoAssignMonth(
  churchId: string,
  year: number,
  month: number,
  dryRun = true,
  ministryId?: string,
  actorUserId?: string,
  actorRole?: string,
  options?: {
    allowAnyMember?: boolean;
    customAssignments?: Array<{
      serviceId: string;
      userId: string;
      position: string;
      ministryId?: string | null;
    }>;
  }
): Promise<AutoAssignResult> {
  const allowAnyMember = options?.allowAnyMember ?? true;
  let effectiveMinistryId = ministryId;
  let ledMinistrySet = new Set<string>();

  if (actorUserId && actorRole === 'LEADER') {
    const led = await prisma.userMinistry.findMany({
      where: { userId: actorUserId, isLeader: true },
      include: { ministry: { select: { id: true, name: true, active: true } } },
    });
    const activeLed = led.filter((m) => m.ministry.active);
    if (activeLed.length === 0) {
      const err = new Error('No lideras ningún ministerio activo');
      (err as Error & { statusCode: number }).statusCode = 403;
      throw err;
    }
    ledMinistrySet = new Set(activeLed.map((m) => m.ministryId));
    if (effectiveMinistryId) {
      if (!ledMinistrySet.has(effectiveMinistryId)) {
        const err = new Error('Solo puedes auto-asignar en los ministerios que lideras');
        (err as Error & { statusCode: number }).statusCode = 403;
        throw err;
      }
    } else {
      const sonidoLed = activeLed.find((m) => m.ministry.name.toLowerCase() === 'sonido');
      effectiveMinistryId = (sonidoLed ?? activeLed[0]!).ministryId;
    }
  }

  if (!dryRun && options?.customAssignments) {
    const requested = options.customAssignments;
    if (requested.length === 0) {
      return {
        year,
        month,
        dryRun: false,
        preview: [],
        summary: {
          servicesProcessed: 0,
          assignmentsCreated: 0,
          positionsSkipped: 0,
          positionsUnassigned: 0,
        },
      };
    }

    const reqServiceIds = [...new Set(requested.map((r) => r.serviceId))];
    const reqUserIds = [...new Set(requested.map((r) => r.userId))];

    const [validServices, validUsers, existingInServices] = await Promise.all([
      prisma.service.findMany({
        where: { id: { in: reqServiceIds }, churchId, deletedAt: null },
        select: { id: true },
      }),
      prisma.user.findMany({
        where: { id: { in: reqUserIds }, churchId, active: true },
        select: {
          id: true,
          ministries: { select: { ministryId: true } },
        },
      }),
      prisma.assignment.findMany({
        where: { serviceId: { in: reqServiceIds }, deletedAt: null },
        select: { serviceId: true, userId: true },
      }),
    ]);

    const validServiceSet = new Set(validServices.map((s) => s.id));
    const userMinistryMap = new Map(
      validUsers.map((u) => [u.id, new Set(u.ministries.map((m) => m.ministryId))])
    );
    const existingPairSet = new Set(
      existingInServices.map((e) => `${e.serviceId}|${e.userId}`)
    );

    const seenBatchPairs = new Set<string>();
    const rowsToCreate: Array<{
      serviceId: string;
      userId: string;
      position: string;
      ministryId: string | null;
      status: 'PENDING';
    }> = [];

    for (const item of requested) {
      if (!validServiceSet.has(item.serviceId)) continue;
      const memberMinistries = userMinistryMap.get(item.userId);
      if (!memberMinistries) continue;

      const resolvedMinistryId = item.ministryId ?? effectiveMinistryId ?? null;
      if (actorRole === 'LEADER') {
        if (!resolvedMinistryId || !ledMinistrySet.has(resolvedMinistryId)) {
          const err = new Error('Solo puedes asignar dentro de los ministerios que lideras');
          (err as Error & { statusCode: number }).statusCode = 403;
          throw err;
        }
        if (!memberMinistries.has(resolvedMinistryId)) {
          const err = new Error('Una persona seleccionada no pertenece a tu ministerio');
          (err as Error & { statusCode: number }).statusCode = 400;
          throw err;
        }
      }

      const pair = `${item.serviceId}|${item.userId}`;
      if (existingPairSet.has(pair) || seenBatchPairs.has(pair)) continue;
      seenBatchPairs.add(pair);

      rowsToCreate.push({
        serviceId: item.serviceId,
        userId: item.userId,
        position: item.position.trim(),
        ministryId: resolvedMinistryId,
        status: 'PENDING' as const,
      });
    }

    if (rowsToCreate.length > 0) {
      await prisma.$transaction(async (tx) => {
        await tx.assignment.createMany({
          data: rowsToCreate,
          skipDuplicates: true,
        });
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
                ministryId: effectiveMinistryId ?? null,
                createdCount: rowsToCreate.length,
                editedInPreview: true,
              },
            },
          });
        }
      });
    }

    return {
      year,
      month,
      dryRun: false,
      preview: [],
      summary: {
        servicesProcessed: reqServiceIds.length,
        assignmentsCreated: rowsToCreate.length,
        positionsSkipped: 0,
        positionsUnassigned: 0,
      },
    };
  }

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
    effectiveMinistryId
      ? prisma.ministry.findFirst({
          where: { id: effectiveMinistryId, churchId, active: true },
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

  const preview: ServiceProposal[] = [];
  let totalCreated = 0;
  let totalSkipped = 0;
  let totalUnassigned = 0;

  const mutableMonthly = new Map(monthlyCount);

  for (const service of services) {
    const dateKey = getDateKeyInTimeZone(service.date, timeZone);
    const shift = getShiftForStartTime(service.startTime);
    const shiftReqs = requirementsMap.get(`${service.serviceTypeId}|${shift}`);
    const reqsForService =
      shiftReqs && shiftReqs.length > 0
        ? shiftReqs
        : shift === 'AFTERNOON'
          ? (requirementsMap.get(`${service.serviceTypeId}|MORNING`) ?? [])
          : [];

    const assignments: AssignmentProposal[] = [];
    const unassigned: UnassignedSlot[] = [];
    const existingCount = service.assignments.length;

    if (reqsForService.length === 0) {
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
        note: `Sin puestos configurados para "${service.serviceType.name}"`,
      });
      continue;
    }

    const alreadyAssignedUserIds = new Set(
      service.assignments.map((a) => a.userId)
    );
    const serviceSlot: ServiceTimeSlot = {
      id: service.id,
      dateKey,
      startTime: service.startTime,
      endTime: service.endTime,
    };

    for (const req of reqsForService) {
      const alreadyCovered = service.assignments.filter((a) =>
        positionMatches(req.position, a.position)
      ).length;

      const slotsNeeded = Math.max(0, req.count - alreadyCovered);

      if (slotsNeeded === 0) {
        totalSkipped++;
        continue;
      }

      for (let slot = 0; slot < slotsNeeded; slot++) {
        const candidates = rankCandidatesForSlot(users, {
          service: serviceSlot,
          requiredPosition: req.position,
          targetMinistryId: targetMinistry?.id ?? null,
          alreadyAssignedInService: alreadyAssignedUserIds,
          unavailableDayKeys,
          unavailableServiceKeys,
          blocksByUser,
          userSlotsByDate,
          monthlyCount: mutableMonthly,
          historicalCount: historicalMap,
        });

        let chosen = candidates[0];
        let isFallback = false;

        // Cambio 1: si falta alguien con el cargo exacto, usar otro miembro disponible del ministerio
        if (!chosen && allowAnyMember) {
          const fallbackCandidates = rankCandidatesForSlot(users, {
            service: serviceSlot,
            requiredPosition: req.position,
            targetMinistryId: targetMinistry?.id ?? null,
            ignorePosition: true,
            alreadyAssignedInService: alreadyAssignedUserIds,
            unavailableDayKeys,
            unavailableServiceKeys,
            blocksByUser,
            userSlotsByDate,
            monthlyCount: mutableMonthly,
            historicalCount: historicalMap,
          });
          if (fallbackCandidates[0]) {
            chosen = fallbackCandidates[0];
            isFallback = true;
          }
        }

        if (!chosen) {
          const poolToDiagnose = allowAnyMember
            ? users.filter((u) =>
                targetMinistry?.id
                  ? u.ministries.some((um) => um.ministryId === targetMinistry.id)
                  : u.ministries.length > 0
              )
            : users.filter((u) =>
                targetMinistry?.id
                  ? u.ministries.some(
                      (um) =>
                        um.ministryId === targetMinistry.id &&
                        positionMatches(req.position, um.position)
                    )
                  : u.ministries.some((um) => positionMatches(req.position, um.position))
              );

          let reason = 'Sin candidatos disponibles para este horario/bloqueo';
          if (poolToDiagnose.length === 0) {
            reason = allowAnyMember
              ? `No hay miembros activos en ${targetMinistry?.name ?? 'el ministerio'}`
              : `Nadie en ${targetMinistry?.name ?? 'el ministerio'} tiene el cargo "${req.position}" en Equipo`;
          } else {
            const counts: Record<string, number> = {};
            const labels: Record<string, string> = {
              ASSIGNED: 'ya asignado',
              BLOCKED: 'bloqueado',
              DAY_OFF: 'día no disponible',
              SERVICE_OFF: 'turno no disponible',
              OVERLAP: 'choque de horario',
            };
            for (const m of poolToDiagnose) {
              const ev = evaluateCandidateAvailability(m.id, serviceSlot, {
                alreadyAssignedInService: alreadyAssignedUserIds,
                unavailableDayKeys,
                unavailableServiceKeys,
                blocksByUser,
                userSlotsByDate,
              });
              const lbl = ev.reason ? (labels[ev.reason] ?? ev.reason) : 'no disponible';
              counts[lbl] = (counts[lbl] ?? 0) + 1;
            }
            const detail = Object.entries(counts)
              .map(([lbl, n]) => `${n} ${lbl}`)
              .join(', ');
            reason = `Sin disponibles (${detail})`;
          }

          unassigned.push({
            position: req.position,
            reason,
          });
          totalUnassigned++;
          continue;
        }

        const matchedMinistry =
          targetMinistry ??
          chosen.ministries.find((um) => positionMatches(req.position, um.position))?.ministry ??
          chosen.ministries[0]?.ministry;

        assignments.push({
          position: req.position,
          userId: chosen.id,
          userName: chosen.name,
          ministryId: matchedMinistry?.id ?? '',
          ministryName: matchedMinistry?.name ?? '',
          ...(isFallback ? { fallback: true } : {}),
        });

        alreadyAssignedUserIds.add(chosen.id);
        mutableMonthly.set(chosen.id, (mutableMonthly.get(chosen.id) ?? 0) + 1);
        const slotList = userSlotsByDate.get(`${chosen.id}|${dateKey}`) ?? [];
        slotList.push(serviceSlot);
        userSlotsByDate.set(`${chosen.id}|${dateKey}`, slotList);
        totalCreated++;
      }
    }

    // Cambio 2: nota clara cuando ya está cubierto
    const note =
      assignments.length === 0 && unassigned.length === 0 && existingCount > 0
        ? `Ya cubierto (${existingCount} asignado${existingCount === 1 ? '' : 's'})`
        : undefined;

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
          await tx.assignment.createMany({
            data: filteredRows,
            skipDuplicates: true,
          });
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