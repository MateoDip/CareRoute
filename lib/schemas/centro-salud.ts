import { z } from "zod";
import { idSchema } from "./comun";
import { camasPorTipoSchema } from "./unidad-cuidados";

export const nivelComplejidadSchema = z.enum(["BAJA", "MEDIA", "ALTA", "CRITICA"]);

/** Los datos propios de un centro: nombre, complejidad, ubicación y coordenadas. */
export const datosCentroSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(3, "El nombre necesita al menos 3 caracteres")
    .max(100, "El nombre no puede superar los 100 caracteres"),
  nivelComplejidad: nivelComplejidadSchema,
  ubicacion: z
    .string()
    .trim()
    .min(5, "La ubicación necesita al menos 5 caracteres")
    .max(200, "La ubicación no puede superar los 200 caracteres"),
  /**
   * Coordenadas en grados decimales (WGS84), para el mapa del traslado (ADR 0013).
   * Opcionales: `null` las borra. El mapa se muestra solo si el centro tiene las dos.
   */
  latitud: z
    .number({ invalid_type_error: "Ingresá un número, ej. -32.9523" })
    .min(-90, "La latitud va de -90 a 90")
    .max(90, "La latitud va de -90 a 90")
    .nullable()
    .optional(),
  longitud: z
    .number({ invalid_type_error: "Ingresá un número, ej. -60.6698" })
    .min(-180, "La longitud va de -180 a 180")
    .max(180, "La longitud va de -180 a 180")
    .nullable()
    .optional(),
});

/**
 * Body de POST /api/centros (ADMIN). El id lo genera la base.
 *
 * `camas`: las camas libres de cada tipo al dar de alta el centro (regla 7). Se
 * crea una unidad por tipo. Si no se manda, todas empiezan en cero.
 */
export const crearCentroSchema = datosCentroSchema.extend({
  camas: camasPorTipoSchema.default({ UTI: 0, UCO: 0, SALA_COMUN: 0, GUARDIA: 0 }),
});

/** Body de PATCH /api/centros/:id (ADMIN): los datos del centro, todos opcionales. Las camas se corrigen aparte. */
export const actualizarCentroSchema = datosCentroSchema
  .partial()
  .refine((datos) => Object.keys(datos).length > 0, {
    message: "Hay que enviar al menos un campo para modificar",
  });

/** Representación completa de un centro ya persistido. */
export const centroSaludSchema = datosCentroSchema.extend({ id: idSchema });

export type DatosCentro = z.infer<typeof datosCentroSchema>;
export type CrearCentro = z.infer<typeof crearCentroSchema>;
export type ActualizarCentro = z.infer<typeof actualizarCentroSchema>;
export type CentroSalud = z.infer<typeof centroSaludSchema>;
