import { z } from 'zod';

const timeRegex = /^\d{2}:\d{2}$/;

const safeHttpUrlSchema = z
  .string()
  .url('URL inválida')
  .max(300)
  .refine(
    (val) => {
      try {
        const u = new URL(val);
        return u.protocol === 'https:' || u.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'Solo se permiten enlaces http:// o https://' }
  );

export const createServiceSchema = z.object({
  serviceTypeId: z.string().min(1, 'El tipo de servicio es requerido'),
  title: z.string().max(120).optional().nullable(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha inválido (YYYY-MM-DD)'),
  startTime: z.string().regex(timeRegex, 'Formato de hora inválido (HH:MM)'),
  endTime: z.string().regex(timeRegex, 'Formato de hora inválido (HH:MM)'),
  location: z.string().max(100).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),

  // Campos de sonido (opcionales)
  soundCheckTime: z.string().regex(timeRegex, 'Formato de hora inválido').optional().nullable(),
  sceneName: z.string().max(100).optional().nullable(),
  patchName: z.string().max(100).optional().nullable(),
  inputListCount: z.number().int().positive().max(500).optional().nullable(),
  setlistUrl: safeHttpUrlSchema.optional().nullable(),
});

export const updateServiceSchema = createServiceSchema.partial();

export const listServicesQuerySchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    serviceTypeId: z.string().optional(),
  })
  .refine(
    (data) => {
      if (!data.from || !data.to) return true;
      const start = new Date(data.from);
      const end = new Date(data.to);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
      if (end < start) return false;
      const diffDays = Math.ceil((end.getTime() - start.getTime()) / 86400000);
      return diffDays <= 366;
    },
    { message: 'El rango de fechas debe ser válido y no superar los 366 días', path: ['to'] }
  );

export type CreateServiceInput = z.infer<typeof createServiceSchema>;
export type UpdateServiceInput = z.infer<typeof updateServiceSchema>;
export type ListServicesQuery = z.infer<typeof listServicesQuerySchema>;

export const autoAssignCustomSlotSchema = z.object({
  serviceId: z.string().min(1),
  position: z.string().min(1).max(60),
  userId: z.string().min(1),
  ministryId: z.string().min(1).optional().nullable(),
});

export const autoAssignSchema = z.object({
  year: z.coerce.number().int().min(2024).max(2100),
  month: z.coerce.number().int().min(0).max(11),
  dryRun: z.boolean().default(true),
  ministryId: z.string().min(1).optional(),
  allowAnyMember: z.boolean().default(true),
  slotsPerService: z.coerce.number().int().min(1).max(10).optional(),
  customAssignments: z.array(autoAssignCustomSlotSchema).max(300).optional(),
});

export type AutoAssignInput = z.infer<typeof autoAssignSchema>;