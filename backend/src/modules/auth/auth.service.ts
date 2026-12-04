import { prisma } from '../../lib/prisma.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  hashToken,
  parseDuration,
} from '../../lib/jwt.js';
import { env } from '../../lib/env.js';
import { sendPasswordResetEmail } from '../../lib/email.js';
import type { RegisterInput, LoginInput } from './auth.schemas.js';
import crypto from 'node:crypto';
import { Role } from '@prisma/client';

export class AuthError extends Error {
  constructor(
    message: string,
    public statusCode: number = 400,
    public code: string = 'AUTH_ERROR'
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

interface SessionContext {
  userAgent?: string;
  ipAddress?: string;
}

const RESET_TTL_MS = 60 * 60 * 1000; // el enlace de recuperación vence en 1 hora
const RESET_COOLDOWN_MS = 60 * 1000; // no se envía otro correo de recuperación antes de 1 minuto

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002';
}

// ===========================================
// REGISTRO
// ===========================================
export async function registerChurchAndAdmin(
  input: RegisterInput,
  ctx: SessionContext = {}
): Promise<{
  user: {
    id: string;
    email: string;
    name: string;
    role: Role;
    churchId: string;
    mustChangePassword: boolean;
  };
  tokens: AuthTokens;
}> {
  // Un correo = una cuenta en toda la plataforma
  const existingUser = await prisma.user.findFirst({
    where: { email: input.email },
  });
  if (existingUser) {
    throw new AuthError('Ya existe un usuario con ese email', 409, 'CONFLICT');
  }

  const existingChurch = await prisma.church.findUnique({
    where: { slug: input.churchSlug },
  });
  if (existingChurch) {
    throw new AuthError('Ya existe una iglesia con ese slug', 409, 'CONFLICT');
  }

  const passwordHash = await hashPassword(input.password);

  // Si dos registros llegan al mismo tiempo, la base de datos rechaza el segundo
  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      const church = await tx.church.create({
        data: {
          name: input.churchName,
          slug: input.churchSlug,
          trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        },
      });

      const user = await tx.user.create({
        data: {
          churchId: church.id,
          email: input.email,
          passwordHash,
          name: input.name,
          phone: input.phone,
          role: 'ADMIN',
        },
      });

      return { church, user };
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AuthError('Ese correo o identificador ya están en uso', 409, 'CONFLICT');
    }
    throw err;
  }

  // Datos iniciales. Si fallan, se revierte la iglesia completa para no dejar una cuenta a medias.
  try {
    const { seedDefaultMinistries } = await import('../ministries/ministries.service.js');
    await seedDefaultMinistries(result.church.id);

    const { seedYearSundays } = await import('../services/services.service.js');
    await seedYearSundays(result.church.id, new Date().getFullYear());
  } catch (err) {
    console.error('[auth] Error al preparar la iglesia nueva, se revierte el registro:', err);
    await prisma.church
      .delete({ where: { id: result.church.id } })
      .catch((delErr) => console.error('[auth] No se pudo revertir el registro:', delErr));
    throw new AuthError(
      'No pudimos preparar tu iglesia. Intenta de nuevo en unos minutos.',
      500,
      'INTERNAL'
    );
  }

  // Creamos una nueva familia de tokens
  const familyId = crypto.randomUUID();

  const tokens = await createSession(result.user.id, result.user.role, familyId, ctx);

  return {
    user: {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
      role: result.user.role,
      churchId: result.church.id,
      mustChangePassword: false,
    },
    tokens,
  };
}

// ===========================================
// LOGIN
// ===========================================
export async function login(
  input: LoginInput,
  ctx: SessionContext = {}
): Promise<{
  user: {
    id: string;
    email: string;
    name: string;
    role: Role;
    churchId: string;
    mustChangePassword: boolean;
  };
  tokens: AuthTokens;
}> {
  const user = await prisma.user.findFirst({
    where: { email: input.email },
  });

  if (!user || !user.active) {
    // Mensaje genérico para no revelar si el correo existe
    throw new AuthError('Credenciales inválidas', 401, 'UNAUTHORIZED');
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    throw new AuthError('Credenciales inválidas', 401, 'UNAUTHORIZED');
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  // Creamos una nueva familia de tokens
  const familyId = crypto.randomUUID();
  const tokens = await createSession(user.id, user.role, familyId, ctx);

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      churchId: user.churchId,
      mustChangePassword: user.mustChangePassword,
    },
    tokens,
  };
}

// ===========================================
// CREAR SESIÓN (Interno)
// ===========================================
async function createSession(
  userId: string,
  role: Role,
  familyId: string,
  ctx: SessionContext
): Promise<AuthTokens> {
  // Access token: solo sub y role (sin email)
  const accessToken = signAccessToken({
    sub: userId,
    role,
  });

  const jti = crypto.randomUUID();
  const refreshToken = signRefreshToken({
    sub: userId,
    jti,
    familyId,
  });

  const expiresAt = new Date(Date.now() + parseDuration(env.JWT_REFRESH_EXPIRES_IN));

  await prisma.refreshToken.create({
    data: {
      userId,
      familyId,
      tokenHash: hashToken(refreshToken),
      expiresAt,
    },
  });

  return { accessToken, refreshToken };
}

// ===========================================
// REFRESH (Rotación con familia)
// ===========================================
export async function refreshSession(
  refreshToken: string,
  ctx: SessionContext = {}
): Promise<AuthTokens> {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw new AuthError('Refresh token inválido o expirado', 401, 'UNAUTHORIZED');
  }

  const tokenHash = hashToken(refreshToken);
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
  });

  // Si no existe o ya fue revocado (posible robo)
  if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
    if (stored && stored.revokedAt) {
      // Revocar toda la familia por seguridad
      await prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId },
        data: { revokedAt: new Date() },
      });
    }
    throw new AuthError('Refresh token revocado o expirado', 401, 'UNAUTHORIZED');
  }

  // Revocar el actual (rotación)
  await prisma.refreshToken.update({
    where: { id: stored.id },
    data: { revokedAt: new Date() },
  });

  const user = await prisma.user.findUnique({ where: { id: payload.sub } });
  if (!user || !user.active) {
    throw new AuthError('Usuario no válido', 401, 'UNAUTHORIZED');
  }

  // Emitir nuevos tokens manteniendo el mismo familyId
  return createSession(user.id, user.role, stored.familyId, ctx);
}

// ===========================================
// LOGOUT
// ===========================================
export async function logout(refreshToken: string): Promise<void> {
  const tokenHash = hashToken(refreshToken);
  await prisma.refreshToken.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// ===========================================
// USUARIO ACTUAL
// ===========================================
export async function getCurrentUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      churchId: true,
      phone: true,
      position: true,
      mustChangePassword: true,
      createdAt: true,
      church: {
        select: {
          id: true,
          name: true,
          slug: true,
          plan: true,
          trialEndsAt: true,
        },
      },
    },
  });

  if (!user) throw new AuthError('Usuario no encontrado', 404, 'NOT_FOUND');
  return user;
}

// ===========================================
// CAMBIO DE CONTRASEÑA
// ===========================================
export async function changeOwnPassword(
  userId: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
  });
  if (!user || !user.active) {
    throw new AuthError('Usuario no válido', 404, 'NOT_FOUND');
  }

  const valid = await verifyPassword(user.passwordHash, currentPassword);
  if (!valid) {
    throw new AuthError('La contraseña actual es incorrecta', 400, 'VALIDATION_ERROR');
  }

  const newHash = await hashPassword(newPassword);
  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash: newHash,
      mustChangePassword: false,
    },
  });

  // Revocar todos los refresh tokens
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// ===========================================
// RECUPERACIÓN DE CONTRASEÑA
// ===========================================
export async function requestPasswordReset(email: string): Promise<void> {
  const user = await prisma.user.findFirst({
    where: { email, active: true },
    include: { church: { select: { name: true } } },
  });

  // No revelamos si el correo existe: no hay error ni log con el correo
  if (!user) return;

  // Cooldown por cuenta: si ya se pidió hace menos de un minuto, no se envía otro correo
  if (user.resetTokenExpiresAt) {
    const emitidoEn = user.resetTokenExpiresAt.getTime() - RESET_TTL_MS;
    if (Date.now() - emitidoEn < RESET_COOLDOWN_MS) return;
  }

  const token = crypto.randomBytes(32).toString('hex');

  // En la base de datos solo se guarda el hash; el token en claro viaja únicamente en el correo
  await prisma.user.update({
    where: { id: user.id },
    data: {
      resetToken: hashToken(token),
      resetTokenExpiresAt: new Date(Date.now() + RESET_TTL_MS),
    },
  });

  const resetUrl = `${env.FRONTEND_URL}/reset-password?token=${token}`;

  // No se espera el envío: la respuesta tarda casi lo mismo exista o no el correo
  void sendPasswordResetEmail({
    to: user.email,
    userName: user.name,
    churchName: user.church.name,
    resetUrl,
  }).catch((err) => console.error('[auth] Error al enviar email de reset:', err));
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const user = await prisma.user.findFirst({
    where: { resetToken: hashToken(token), active: true },
  });

  if (!user) {
    throw new AuthError('Token inválido', 400, 'VALIDATION_ERROR');
  }

  if (!user.resetTokenExpiresAt || user.resetTokenExpiresAt < new Date()) {
    throw new AuthError('El token ha expirado. Solicita uno nuevo.', 400, 'VALIDATION_ERROR');
  }

  const passwordHash = await hashPassword(newPassword);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash,
      mustChangePassword: false,
      resetToken: null,
      resetTokenExpiresAt: null,
    },
  });

  await prisma.refreshToken.updateMany({
    where: { userId: user.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}