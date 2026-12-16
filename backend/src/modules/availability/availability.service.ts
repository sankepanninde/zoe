import { prisma } from '../../lib/prisma.js';
import { AuthError } from '../auth/auth.service.js';
import {
  getDateKeyInTimeZone,
  isDateBlockedByRules,
  iterateDateKeys,
  toUtcDateKey,
} from '../services/scheduling.logic.js';

export async function getMyAvailability(userId: string, query: { desde: string; hasta: string }) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { church: { select: { timezone: true } } },
  });
  if (!user) throw new AuthError('Usuario no encontrado', 404);

  const timeZone = user.church?.timezone || 'America/Bogota';
  const start = new Date(`${query.desde}T00:00:00.000Z`);
  const end = new Date(`${query.hasta}T23:59:59.999Z`);

  const [blocks, daysConfig, serviceConfigs, userMinistries, services] = await Promise.all([
    prisma.availabilityBlock.findMany({
      where: { userId },
      orderBy: { desde: 'asc' },
    }),
    prisma.availability.findMany({
      where: { userId, date: { gte: start, lte: end } },
    }),
    prisma.availabilityService.findMany({
      where: { userId },
    }),
    prisma.userMinistry.findMany({
      where: { userId },
      include: { ministry: { select: { id: true, name: true } } },
    }),
    prisma.service.findMany({
      where: {
        churchId: user.churchId,
        deletedAt: null,
        status: { not: 'CANCELLED' },
        date: { gte: start, lte: end },
      },
      include: {
        serviceType: { select: { name: true } },
        assignments: {
          where: { deletedAt: null, userId },
          include: { ministry: { select: { name: true } } },
        },
      },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    }),
  ]);

  const dayConfigMap = new Map(
    daysConfig.map((d) => [toUtcDateKey(d.date), d.available])
  );
  const serviceConfigMap = new Map(
    serviceConfigs.map((s) => [s.serviceId, s.estado])
  );
  const primaryMinistryName = userMinistries[0]?.ministry?.name ?? 'Iglesia';

  const servicesByDate = new Map<string, typeof services>();
  for (const s of services) {
    const dk = getDateKeyInTimeZone(s.date, timeZone);
    const list = servicesByDate.get(dk) ?? [];
    list.push(s);
    servicesByDate.set(dk, list);
  }

  const dateKeys = iterateDateKeys(query.desde, query.hasta);
  const result = dateKeys.map((dateStr) => {
    const bloqueado = isDateBlockedByRules(dateStr, blocks);
    const dayOverride = dayConfigMap.get(dateStr);
    const estadoDia =
      dayOverride === true
        ? 'DISPONIBLE'
        : dayOverride === false
          ? 'NO_DISPONIBLE'
          : null;

    const servicesOfDay = (servicesByDate.get(dateStr) ?? []).map((s) => {
      const assignedMinistry =
        s.assignments[0]?.ministry?.name ?? primaryMinistryName;
      const sConfig = serviceConfigMap.get(s.id);

      let estado = 'PENDIENTE';
      let fuente = 'pendiente';

      if (bloqueado) {
        estado = 'NO_DISPONIBLE';
        fuente = 'bloqueo';
      } else if (sConfig) {
        estado = sConfig;
        fuente = 'servicio';
      } else if (dayOverride !== undefined) {
        estado = dayOverride ? 'DISPONIBLE' : 'NO_DISPONIBLE';
        fuente = 'dia';
      }

      return {
        serviceId: s.id,
        nombre: s.title ?? s.serviceType.name,
        tipo: s.serviceType.name,
        ministerio: assignedMinistry,
        horaInicio: s.startTime,
        horaFin: s.endTime,
        estado,
        fuente,
      };
    });

    return {
      fecha: dateStr,
      bloqueado,
      estado: estadoDia,
      servicios: servicesOfDay,
    };
  });

  const bloqueos = blocks.map((b) => ({
    id: b.id,
    desde: toUtcDateKey(b.desde),
    hasta: toUtcDateKey(b.hasta),
    repite:
      b.repite === 'ANUAL'
        ? 'anual'
        : b.repite === 'MENSUAL'
          ? 'mensual'
          : 'ninguna',
    motivo: b.motivo ?? null,
  }));

  return { dias: result, bloqueos };
}

export async function listBlocks(
  userId: string,
  query: { desde: string; hasta: string }
) {
  const start = new Date(`${query.desde}T00:00:00.000Z`);
  const end = new Date(`${query.hasta}T23:59:59.999Z`);

  const blocks = await prisma.availabilityBlock.findMany({
    where: {
      userId,
      desde: { lte: end },
      hasta: { gte: start },
    },
    orderBy: { desde: 'asc' },
  });

  return blocks.map((b) => ({
    id: b.id,
    desde: toUtcDateKey(b.desde),
    hasta: toUtcDateKey(b.hasta),
    repite:
      b.repite === 'ANUAL'
        ? 'anual'
        : b.repite === 'MENSUAL'
          ? 'mensual'
          : 'ninguna',
    motivo: b.motivo ?? null,
  }));
}

export async function setDayState(
  userId: string,
  fecha: string,
  estado: 'DISPONIBLE' | 'NO_DISPONIBLE'
) {
  const date = new Date(`${fecha}T12:00:00.000Z`);
  const available = estado === 'DISPONIBLE';

  await prisma.availability.upsert({
    where: { userId_date: { userId, date } },
    update: { available },
    create: { userId, date, available },
  });
}

export async function setDaysBatchState(
  userId: string,
  fechas: string[],
  estado: 'DISPONIBLE' | 'NO_DISPONIBLE'
) {
  const available = estado === 'DISPONIBLE';
  const uniqueDates = Array.from(new Set(fechas));

  await prisma.$transaction(async (tx) => {
    for (const fecha of uniqueDates) {
      const date = new Date(`${fecha}T12:00:00.000Z`);
      await tx.availability.upsert({
        where: { userId_date: { userId, date } },
        update: { available },
        create: { userId, date, available },
      });
    }
  });
}

export async function setServiceState(
  userId: string,
  serviceId: string,
  estado: 'DISPONIBLE' | 'NO_DISPONIBLE' | null
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { churchId: true },
  });
  if (!user) throw new AuthError('Usuario no encontrado', 404);

  const service = await prisma.service.findFirst({
    where: { id: serviceId, churchId: user.churchId, deletedAt: null },
    select: { id: true },
  });
  if (!service) throw new AuthError('Servicio no encontrado', 404);

  if (estado === null) {
    await prisma.availabilityService.deleteMany({ where: { userId, serviceId } });
  } else {
    await prisma.availabilityService.upsert({
      where: { userId_serviceId: { userId, serviceId } },
      update: { estado },
      create: { userId, serviceId, estado },
    });
  }
}

export async function createBlock(
  userId: string,
  data: { desde: string; hasta: string; repite: string; motivo?: string }
) {
  const desde = new Date(`${data.desde}T12:00:00.000Z`);
  const hasta = new Date(`${data.hasta}T12:00:00.000Z`);

  const repiteEnum =
    data.repite === 'anual' ? 'ANUAL' : data.repite === 'mensual' ? 'MENSUAL' : 'NINGUNA';

  return prisma.availabilityBlock.create({
    data: { userId, desde, hasta, repite: repiteEnum, motivo: data.motivo },
  });
}

export async function updateBlock(
  userId: string,
  id: string,
  data: { desde?: string; hasta?: string; repite?: string; motivo?: string }
) {
  const block = await prisma.availabilityBlock.findFirst({ where: { id, userId } });
  if (!block) throw new AuthError('Bloqueo no encontrado', 404);

  return prisma.availabilityBlock.update({
    where: { id },
    data: {
      ...(data.desde && { desde: new Date(`${data.desde}T12:00:00.000Z`) }),
      ...(data.hasta && { hasta: new Date(`${data.hasta}T12:00:00.000Z`) }),
      ...(data.repite && {
        repite:
          data.repite === 'anual'
            ? 'ANUAL'
            : data.repite === 'mensual'
              ? 'MENSUAL'
              : 'NINGUNA',
      }),
      ...(data.motivo !== undefined && { motivo: data.motivo }),
    },
  });
}

export async function deleteBlock(userId: string, id: string) {
  const block = await prisma.availabilityBlock.findFirst({ where: { id, userId } });
  if (!block) throw new AuthError('Bloqueo no encontrado', 404);
  await prisma.availabilityBlock.delete({ where: { id } });
}