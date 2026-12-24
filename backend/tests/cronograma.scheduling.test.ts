import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { crearEscenarioCronograma, crearUsuarioDeTest } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

describe('Cronograma: servicios, semilla anual y disponibilidad del equipo', () => {
  it('CRUD completo de servicio especial, estados y soft-delete', async () => {
    const esc = await crearEscenarioCronograma();

    // Crear servicio especial
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/services',
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
      payload: {
        serviceTypeId: esc.serviceType.id,
        title: 'Vigilia Especial',
        date: '2026-11-20',
        startTime: '19:00',
        endTime: '22:00',
        location: 'Auditorio Principal',
        soundCheckTime: '17:30',
        sceneName: 'Vigilia 2026',
        patchName: 'Patch A',
        inputListCount: 24,
        setlistUrl: 'https://ejemplo.com/setlist',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().service;
    expect(created.title).toBe('Vigilia Especial');
    expect(created.inputListCount).toBe(24);

    // Editar ficha
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/services/${created.id}`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
      payload: { title: 'Vigilia Confirmada', inputListCount: 32 },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().service.title).toBe('Vigilia Confirmada');

    // Cambiar estado: CANCELLED -> CONFIRMED
    const cancelRes = await app.inject({
      method: 'PATCH',
      url: `/api/services/${created.id}/status`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
      payload: { status: 'CANCELLED' },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().service.status).toBe('CANCELLED');

    const reactivateRes = await app.inject({
      method: 'PATCH',
      url: `/api/services/${created.id}/status`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
      payload: { status: 'CONFIRMED' },
    });
    expect(reactivateRes.statusCode).toBe(200);
    expect(reactivateRes.json().service.status).toBe('CONFIRMED');

    // Eliminar (soft-delete) y confirmar que no vuelve a listarse
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/services/${created.id}`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
    });
    expect(delRes.statusCode).toBe(204);

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/services?from=2026-11-01&to=2026-11-30',
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().services.some((s: { id: string }) => s.id === created.id)).toBe(false);
  });

  it('Semilla anual de domingos crea 2 turnos por domingo y es idempotente', async () => {
    const esc = await crearEscenarioCronograma();

    const firstSeed = await app.inject({
      method: 'POST',
      url: '/api/services/seed-year',
      headers: { authorization: `Bearer ${esc.admin.accessToken}` },
      payload: { year: 2027 },
    });
    expect(firstSeed.statusCode).toBe(200);
    const body1 = firstSeed.json();
    expect(body1.sundaysCount).toBe(52);
    expect(body1.servicesCreated).toBe(104);
    expect(body1.servicesSkipped).toBe(0);

    const secondSeed = await app.inject({
      method: 'POST',
      url: '/api/services/seed-year',
      headers: { authorization: `Bearer ${esc.admin.accessToken}` },
      payload: { year: 2027 },
    });
    expect(secondSeed.statusCode).toBe(200);
    const body2 = secondSeed.json();
    expect(body2.servicesCreated).toBe(0);
    expect(body2.servicesSkipped).toBe(104);
  });

  it('Disponibilidad del equipo detecta ASSIGNED, DAY_OFF, SERVICE_OFF, BLOCKED y OVERLAP', async () => {
    const esc = await crearEscenarioCronograma();
    const churchId = esc.church.id;

    const uDayOff = await crearUsuarioDeTest({ churchId, role: 'SIERVO', name: 'Siervo Día Libre' });
    const uSvcOff = await crearUsuarioDeTest({ churchId, role: 'SIERVO', name: 'Siervo Turno Off' });
    const uBlocked = await crearUsuarioDeTest({ churchId, role: 'SIERVO', name: 'Siervo Bloqueado' });
    const uOverlap = await crearUsuarioDeTest({ churchId, role: 'SIERVO', name: 'Siervo Choque' });
    const uFree = await crearUsuarioDeTest({ churchId, role: 'SIERVO', name: 'Siervo Disponible' });

    await prisma.userMinistry.createMany({
      data: [uDayOff, uSvcOff, uBlocked, uOverlap, uFree].map((u) => ({
        userId: u.user.id,
        ministryId: esc.minSonido.id,
        isLeader: false,
        position: 'FOH',
      })),
    });

    // Servicio paralelo que se cruza en horario con esc.service (10:00-12:00)
    const overlappingSvc = await prisma.service.create({
      data: {
        churchId,
        serviceTypeId: esc.serviceType.id,
        title: 'Culto Paralelo',
        date: new Date(`${esc.todayKey}T12:00:00.000Z`),
        startTime: '11:00',
        endTime: '13:00',
      },
    });

    // 1) Asignado en esc.service
    await prisma.assignment.create({
      data: {
        serviceId: esc.service.id,
        userId: esc.siervo.user.id,
        ministryId: esc.minSonido.id,
        position: 'FOH',
      },
    });

    // 2) Día no disponible vía API
    await app.inject({
      method: 'PUT',
      url: `/api/availability/me/days/${esc.todayKey}`,
      headers: { authorization: `Bearer ${uDayOff.accessToken}` },
      payload: { estado: 'NO_DISPONIBLE' },
    });

    // 3) Turno específico no disponible vía API
    await app.inject({
      method: 'PUT',
      url: `/api/availability/me/services/${esc.service.id}`,
      headers: { authorization: `Bearer ${uSvcOff.accessToken}` },
      payload: { estado: 'NO_DISPONIBLE' },
    });

    // 4) Bloqueo por rango vía API
    await app.inject({
      method: 'POST',
      url: '/api/availability/me/blocks',
      headers: { authorization: `Bearer ${uBlocked.accessToken}` },
      payload: {
        desde: esc.todayKey,
        hasta: esc.todayKey,
        repite: 'ninguna',
        motivo: 'Viaje',
      },
    });

    // 5) Asignado al servicio que choca en horario
    await prisma.assignment.create({
      data: {
        serviceId: overlappingSvc.id,
        userId: uOverlap.user.id,
        ministryId: esc.minSonido.id,
        position: 'FOH',
      },
    });

    const avRes = await app.inject({
      method: 'GET',
      url: `/api/services/${esc.service.id}/team-availability`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
    });
    expect(avRes.statusCode).toBe(200);

    const byId = new Map<string, { available: boolean; reason: string | null }>(
      avRes.json().availability.map((e: { userId: string; available: boolean; reason: string | null }) => [
        e.userId,
        e,
      ])
    );

    expect(byId.get(esc.siervo.user.id)).toMatchObject({ available: false, reason: 'ASSIGNED' });
    expect(byId.get(uDayOff.user.id)).toMatchObject({ available: false, reason: 'DAY_OFF' });
    expect(byId.get(uSvcOff.user.id)).toMatchObject({ available: false, reason: 'SERVICE_OFF' });
    expect(byId.get(uBlocked.user.id)).toMatchObject({ available: false, reason: 'BLOCKED' });
    expect(byId.get(uOverlap.user.id)).toMatchObject({ available: false, reason: 'OVERLAP' });
    expect(byId.get(uFree.user.id)).toMatchObject({ available: true, reason: null });
  });

  it('Rechaza asignación duplicada (409) y persona ajena al ministerio del Líder (400)', async () => {
    const esc = await crearEscenarioCronograma();
    const ajeno = await crearUsuarioDeTest({
      churchId: esc.church.id,
      role: 'SIERVO',
      name: 'Siervo Alabanza',
    });
    await prisma.userMinistry.create({
      data: { userId: ajeno.user.id, ministryId: esc.minAlabanza.id, isLeader: false },
    });

    // Asignación válida
    const first = await app.inject({
      method: 'POST',
      url: `/api/services/${esc.service.id}/assignments`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
      payload: {
        userId: esc.siervo.user.id,
        position: 'FOH',
        ministryId: esc.minSonido.id,
      },
    });
    expect(first.statusCode).toBe(201);

    // Duplicado en mismo servicio -> 409
    const dup = await app.inject({
      method: 'POST',
      url: `/api/services/${esc.service.id}/assignments`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
      payload: {
        userId: esc.siervo.user.id,
        position: 'Monitores',
        ministryId: esc.minSonido.id,
      },
    });
    expect(dup.statusCode).toBe(409);

    // Persona que no pertenece a Sonido -> 400
    const outOfMinistry = await app.inject({
      method: 'POST',
      url: `/api/services/${esc.service.id}/assignments`,
      headers: { authorization: `Bearer ${esc.leader.accessToken}` },
      payload: {
        userId: ajeno.user.id,
        position: 'FOH',
        ministryId: esc.minSonido.id,
      },
    });
    expect(outOfMinistry.statusCode).toBe(400);
  });
});