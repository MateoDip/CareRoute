import {
  Prisma,
  type EstadoSolicitud,
  type EventoBitacora,
  type OrigenNivelUrgencia,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type {
  ActualizarSolicitud,
  CrearSolicitud,
} from "@/lib/schemas/solicitud-traslado";
import type { EvaluacionAGuardar } from "@/lib/schemas/evaluacion-triaje";

/**
 * Capa de consultas de SolicitudTraslado.
 *
 * Reglas que se respetan acá:
 *  - Este archivo no conoce el objeto Request. Recibe datos, devuelve datos.
 *  - La pertenencia se resuelve en el `where` (clase 6): toda consulta que
 *    devuelve una solicitud recibe el centro del usuario de la sesión. Si no es
 *    suya, devuelve null y el handler responde 404 — nunca un `if` en route.ts.
 *  - Todo listado lleva `take` y todo `select` es explícito: lo que no se
 *    selecciona no se puede filtrar por accidente. Hay datos de pacientes.
 *  - Las escrituras que dependen del estado son condicionales (`updateMany` con
 *    el estado esperado en el `where`): si otro usuario cambió la solicitud en el
 *    medio, no se pisa nada y se devuelve null.
 *  - Regla 6 (clase 14): `pacienteDniActivo` lleva el DNI mientras la derivación
 *    está abierta y null cuando se cierra. Lo escriben solo las funciones de este
 *    archivo: al crear, al corregir el DNI, al rechazar y al finalizar el
 *    traslado.
 *  - Regla 7: `unidadOcupadaId` (la cama del paciente en el destino) cambia
 *    siempre en la misma transacción que el contador de camas de esa unidad:
 *    al aprobar, al rechazar una aprobada, al pasar de unidad y al dar el alta.
 */

const LIMITE_LISTADO = 50;

const camposSolicitud = {
  id: true,
  centroOrigenId: true,
  centroDestinoId: true,
  pacienteDni: true,
  estado: true,
  fechaSolicitud: true,
  fechaAprobacion: true,
  unidadOcupadaId: true,
  fechaAlta: true,
} satisfies Prisma.SolicitudTrasladoSelect;

const camposEvaluacion = {
  id: true,
  frecuenciaCardiaca: true,
  presionSistolica: true,
  presionDiastolica: true,
  nivelUrgenciaSugerido: true,
  origenNivel: true,
} satisfies Prisma.EvaluacionTriajeSelect;

/**
 * El nombre de cada centro, para que el listado y la ficha digan "desde Hospital
 * X" y no un id, y sus coordenadas para el mapa del traslado (ADR 0013). Se suma
 * en las lecturas, no en las escrituras.
 */
const camposCentros = {
  centroOrigen: { select: { nombre: true, latitud: true, longitud: true } },
  centroDestino: { select: { nombre: true, latitud: true, longitud: true } },
} satisfies Prisma.SolicitudTrasladoSelect;

/** Desde qué lado de la derivación mira el usuario. */
export type LadoDerivacion = "cualquiera" | "origen" | "destino";

function filtroPorLado(
  centroSaludId: string,
  lado: LadoDerivacion,
): Prisma.SolicitudTrasladoWhereInput {
  if (lado === "origen") return { centroOrigenId: centroSaludId };
  if (lado === "destino") return { centroDestinoId: centroSaludId };
  return {
    OR: [{ centroOrigenId: centroSaludId }, { centroDestinoId: centroSaludId }],
  };
}

export async function listarSolicitudesDelCentro(params: {
  centroSaludId: string;
  rol?: "origen" | "destino";
  estado?: EstadoSolicitud;
}) {
  const { centroSaludId, rol, estado } = params;

  return prisma.solicitudTraslado.findMany({
    where: {
      AND: [filtroPorLado(centroSaludId, rol ?? "cualquiera"), estado ? { estado } : {}],
    },
    select: {
      ...camposSolicitud,
      ...camposCentros,
      // Solo el nivel: el listado lo muestra con el color del triaje.
      evaluacionTriaje: { select: { nivelUrgenciaSugerido: true } },
    },
    orderBy: { fechaSolicitud: "desc" },
    take: LIMITE_LISTADO,
  });
}

/**
 * La solicitud, solo si el centro del usuario está del lado pedido.
 *
 *  - "cualquiera": origen o destino (lecturas: ficha, bitácora, ranking).
 *  - "origen": lo que hace el médico derivante (corregir, triaje, elegir destino).
 *  - "destino": lo que hace el médico receptor (aprobar).
 *
 * null significa "no existe" o "no es de tu centro": el handler responde 404 en
 * los dos casos, a propósito. Un 403 confirmaría que el id es real.
 */
export async function obtenerSolicitudDelCentro(
  id: string,
  centroSaludId: string,
  lado: LadoDerivacion = "cualquiera",
) {
  return prisma.solicitudTraslado.findFirst({
    where: { id, ...filtroPorLado(centroSaludId, lado) },
    select: {
      ...camposSolicitud,
      ...camposCentros,
      evaluacionTriaje: { select: camposEvaluacion },
      // Regla 7: en qué unidad está internado el paciente (solo el tipo).
      unidadOcupada: { select: { tipo: true } },
      asignacionesTripulacion: {
        select: {
          asignadaEn: true,
          tripulacionMedica: {
            select: {
              id: true,
              patenteAmbulancia: true,
              paramedicoResponsable: true,
              estado: true,
            },
          },
        },
        orderBy: { asignadaEn: "asc" },
      },
    },
  });
}

/**
 * El índice único (centroOrigenId, pacienteDniActivo) rechazó la escritura: el
 * paciente ya tiene una derivación abierta en ese centro (regla 6). Es un
 * resultado esperado —un doble toque, dos pestañas, dos médicos a la vez—, no un
 * error del servidor: se devuelve, no se lanza. Es el único @unique de la tabla
 * además del id.
 */
function esDerivacionAbiertaDuplicada(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** La derivación abierta del paciente en ese centro, para decirle cuál es. null si no hay. */
export async function buscarDerivacionAbierta(centroOrigenId: string, pacienteDni: string) {
  return prisma.solicitudTraslado.findFirst({
    where: { centroOrigenId, pacienteDniActivo: pacienteDni },
    select: { id: true },
  });
}

/**
 * Crea la solicitud, o devuelve null si el paciente ya tiene una derivación
 * abierta desde ese centro (regla 6).
 *
 * No pregunta antes: entre "¿ya tiene una?" y guardar hay un hueco por el que
 * pasan dos pedidos simultáneos (clase 14). Intenta guardar y la base, con el
 * índice único, acepta el primero y rechaza el resto (P2002).
 */
export async function crearSolicitud(
  datos: CrearSolicitud,
  centroOrigenId: string,
) {
  try {
    return await prisma.solicitudTraslado.create({
      data: {
        pacienteDni: datos.pacienteDni,
        pacienteDniActivo: datos.pacienteDni,
        centroOrigenId,
      },
      select: camposSolicitud,
    });
  } catch (error) {
    if (esDerivacionAbiertaDuplicada(error)) return null;
    throw error;
  }
}

export type ResultadoCorreccion =
  | { resultado: "CORREGIDA"; solicitud: Prisma.SolicitudTrasladoGetPayload<{ select: typeof camposSolicitud }> }
  | { resultado: "ESTADO_CAMBIO" }
  | { resultado: "DERIVACION_ABIERTA" };

/**
 * Corrige el DNI solo si sigue PENDIENTE y es del centro de origen.
 *
 * Si el DNI nuevo es de un paciente con otra derivación abierta en el centro, la
 * base lo rechaza con el mismo índice único que al crear (regla 6).
 */
export async function actualizarSolicitudPendiente(params: {
  id: string;
  centroOrigenId: string;
  datos: ActualizarSolicitud;
}): Promise<ResultadoCorreccion> {
  const { id, centroOrigenId, datos } = params;
  try {
    const { count } = await prisma.solicitudTraslado.updateMany({
      where: { id, centroOrigenId, estado: "PENDIENTE" },
      data: datos.pacienteDni
        ? { ...datos, pacienteDniActivo: datos.pacienteDni }
        : datos,
    });
    if (count === 0) return { resultado: "ESTADO_CAMBIO" };
  } catch (error) {
    if (esDerivacionAbiertaDuplicada(error)) return { resultado: "DERIVACION_ABIERTA" };
    throw error;
  }

  const solicitud = await prisma.solicitudTraslado.findUniqueOrThrow({
    where: { id },
    select: camposSolicitud,
  });
  return { resultado: "CORREGIDA", solicitud };
}

/**
 * Guarda la evaluación y pasa la solicitud a EVALUANDO, las dos cosas o ninguna.
 *
 * El cambio de estado es condicional (solo desde PENDIENTE) y va primero: si dos
 * médicos mandan el triaje a la vez, el segundo no pasa el `where`, se devuelve
 * null (→ 409) y nunca llega a chocar con el @unique de `solicitudId` (→ 500).
 */
export async function registrarEvaluacion(
  solicitudId: string,
  datos: EvaluacionAGuardar & { origenNivel: OrigenNivelUrgencia },
) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.solicitudTraslado.updateMany({
      where: { id: solicitudId, estado: "PENDIENTE" },
      data: { estado: "EVALUANDO" },
    });
    if (count === 0) return null;

    return tx.evaluacionTriaje.create({
      data: { solicitudId, ...datos },
      select: { ...camposEvaluacion, solicitudId: true },
    });
  });
}

/**
 * El médico derivante elige el centro de destino del ranking (HU04).
 *
 * Condicional a EVALUANDO y al centro de origen: una vez aprobada, el destino ya
 * reservó la cama y no se cambia. Devuelve null si no pasó el `where`.
 */
export async function asignarDestino(params: {
  solicitudId: string;
  centroOrigenId: string;
  centroDestinoId: string;
}) {
  const { solicitudId, centroOrigenId, centroDestinoId } = params;
  const { count } = await prisma.solicitudTraslado.updateMany({
    where: { id: solicitudId, centroOrigenId, estado: "EVALUANDO" },
    data: { centroDestinoId },
  });
  if (count === 0) return null;

  return prisma.solicitudTraslado.findUnique({
    where: { id: solicitudId },
    select: camposSolicitud,
  });
}

export async function listarBitacora(solicitudId: string) {
  return prisma.registroBitacora.findMany({
    where: { solicitudId },
    select: {
      id: true,
      fechaHora: true,
      evento: true,
      observaciones: true,
      tripulacionMedicaId: true,
    },
    orderBy: { fechaHora: "asc" },
    take: LIMITE_LISTADO,
  });
}

/** Se lanza adentro de la transacción solo para deshacerla. Nunca sale de acá. */
class SinCamaAlReservar extends Error {}

export type ResultadoAprobacion =
  | { resultado: "APROBADA"; solicitud: Prisma.SolicitudTrasladoGetPayload<{ select: typeof camposSolicitud }> }
  | { resultado: "ESTADO_CAMBIO" }
  | { resultado: "SIN_CAMA" };

/**
 * Operación del flujo principal (HU04): el receptor confirma, se reserva la cama
 * y la solicitud pasa a APROBADA con fecha y hora de la decisión (HU04).
 *
 * Todo o nada, en una transacción:
 *  1. Cambio de estado condicional (EVALUANDO y destino = su centro). Si no pasa,
 *     otro usuario la cambió en el medio → ESTADO_CAMBIO.
 *  2. Descuento de cama condicional (`camasDisponibles > 0`). Si otro médico tomó
 *     la última cama entre la verificación y este punto, se deshace el paso 1
 *     → SIN_CAMA. Es el caso de error "en el instante exacto de la confirmación".
 *
 * Los dos resultados negativos son esperados: se devuelven, no se lanzan.
 */
export async function aprobarSolicitud(params: {
  solicitudId: string;
  centroDestinoId: string;
  unidadId: string;
}): Promise<ResultadoAprobacion> {
  const { solicitudId, centroDestinoId, unidadId } = params;

  try {
    return await prisma.$transaction(async (tx) => {
      const cambio = await tx.solicitudTraslado.updateMany({
        where: { id: solicitudId, centroDestinoId, estado: "EVALUANDO" },
        // La derivación recuerda qué cama reservó (regla 7).
        data: { estado: "APROBADA", fechaAprobacion: new Date(), unidadOcupadaId: unidadId },
      });
      if (cambio.count === 0) return { resultado: "ESTADO_CAMBIO" as const };

      const reserva = await tx.unidadCuidados.updateMany({
        where: { id: unidadId, camasDisponibles: { gt: 0 } },
        data: { camasDisponibles: { decrement: 1 } },
      });
      if (reserva.count === 0) throw new SinCamaAlReservar();

      const solicitud = await tx.solicitudTraslado.findUniqueOrThrow({
        where: { id: solicitudId },
        select: camposSolicitud,
      });
      return { resultado: "APROBADA" as const, solicitud };
    });
  } catch (error) {
    if (error instanceof SinCamaAlReservar) return { resultado: "SIN_CAMA" };
    throw error;
  }
}

/**
 * Pasa la solicitud a RECHAZADA y, si tenía cama reservada, la devuelve.
 *
 * Si hay que liberar cama lo decide `liberaCamaAlRechazar` (lib/reglas-solicitud.ts)
 * y llega acá como la unidad que la derivación tenía reservada (regla 7): esta
 * función no decide, ejecuta.
 *
 * El cambio de estado es condicional al estado que leyó el handler: si en el
 * medio alguien la aprobó o la rechazó, no se toca nada y se devuelve null.
 */
export async function rechazarSolicitud(params: {
  solicitudId: string;
  estadoLeido: EstadoSolicitud;
  unidadALiberarId: string | null;
}) {
  const { solicitudId, estadoLeido, unidadALiberarId } = params;

  return prisma.$transaction(async (tx) => {
    // Cerrada: el paciente ya se puede volver a derivar desde ese centro (regla 6).
    const cambio = await tx.solicitudTraslado.updateMany({
      where: { id: solicitudId, estado: estadoLeido },
      data: { estado: "RECHAZADA", pacienteDniActivo: null, unidadOcupadaId: null },
    });
    if (cambio.count === 0) return null;

    if (unidadALiberarId) {
      await tx.unidadCuidados.update({
        where: { id: unidadALiberarId },
        data: { camasDisponibles: { increment: 1 } },
      });
    }

    return tx.solicitudTraslado.findUnique({
      where: { id: solicitudId },
      select: camposSolicitud,
    });
  });
}

/**
 * Seguimiento del traslado (HU07, ADR 0011): APROBADA → EN_CURSO cuando el
 * paciente sale del origen, y EN_CURSO → FINALIZADA cuando llega al destino.
 * Qué transición corresponde y quién puede hacerla lo decide el caso de uso.
 *
 * El cambio de estado y el evento de bitácora van juntos o no va ninguno: un
 * traslado EN_CURSO sin "Paciente a bordo" en la bitácora sería un historial
 * que no cuenta lo que pasó. Igual que en el rechazo, el cambio es condicional
 * al estado que leyó el caso: si en el medio otro usuario la cambió, no se toca
 * nada y se devuelve null.
 *
 * Al finalizar se cierra la derivación (regla 6): pacienteDniActivo vuelve a
 * null y el paciente se puede derivar de nuevo desde su centro.
 */
export async function avanzarTraslado(params: {
  solicitudId: string;
  estadoLeido: EstadoSolicitud;
  nuevoEstado: "EN_CURSO" | "FINALIZADA";
  evento: EventoBitacora;
}) {
  const { solicitudId, estadoLeido, nuevoEstado, evento } = params;

  return prisma.$transaction(async (tx) => {
    const cambio = await tx.solicitudTraslado.updateMany({
      where: { id: solicitudId, estado: estadoLeido },
      data:
        nuevoEstado === "FINALIZADA"
          ? { estado: nuevoEstado, pacienteDniActivo: null }
          : { estado: nuevoEstado },
    });
    if (cambio.count === 0) return null;

    await tx.registroBitacora.create({
      data: { solicitudId, evento },
    });

    return tx.solicitudTraslado.findUnique({
      where: { id: solicitudId },
      select: camposSolicitud,
    });
  });
}

/**
 * Regla 7: el receptor da de alta al paciente internado. Todo o nada:
 *  1. La derivación deja de ocupar la cama, condicional a que siga en la misma
 *     unidad y sin alta. Si otro pedido ya le dio el alta (o lo pasó de unidad),
 *     no pasa el `where` y se devuelve null: la cama no se libera dos veces.
 *  2. La cama vuelve a quedar libre en esa unidad.
 *  3. Queda "Alta del paciente" en la bitácora.
 */
export async function darDeAlta(params: { solicitudId: string; unidadOcupadaId: string }) {
  const { solicitudId, unidadOcupadaId } = params;

  return prisma.$transaction(async (tx) => {
    const cambio = await tx.solicitudTraslado.updateMany({
      where: { id: solicitudId, estado: "FINALIZADA", unidadOcupadaId, fechaAlta: null },
      data: { unidadOcupadaId: null, fechaAlta: new Date() },
    });
    if (cambio.count === 0) return null;

    await tx.unidadCuidados.update({
      where: { id: unidadOcupadaId },
      data: { camasDisponibles: { increment: 1 } },
    });
    await tx.registroBitacora.create({
      data: { solicitudId, evento: "ALTA_DEL_PACIENTE" },
    });

    return tx.solicitudTraslado.findUnique({
      where: { id: solicitudId },
      select: camposSolicitud,
    });
  });
}

/** Se lanza adentro de la transacción solo para deshacerla. Nunca sale de acá. */
class SinCamaAlCambiar extends Error {}

export type ResultadoCambioDeUnidad =
  | { resultado: "CAMBIADA" }
  | { resultado: "ESTADO_CAMBIO" }
  | { resultado: "SIN_CAMA" };

/**
 * Regla 7: el receptor pasa al paciente internado a otra unidad de su centro
 * (por ejemplo, de UTI a sala común). Todo o nada, en una transacción:
 *  1. La derivación pasa a ocupar la unidad nueva, condicional a que siga en la
 *     anterior y sin alta → si no, ESTADO_CAMBIO.
 *  2. Ocupa una cama de la nueva solo si queda alguna (`camasDisponibles > 0`);
 *     si no queda, se deshace todo → SIN_CAMA ("Capacidad agotada").
 *  3. Libera la cama de la anterior y deja el pase en la bitácora.
 */
export async function cambiarDeUnidad(params: {
  solicitudId: string;
  unidadActualId: string;
  unidadNuevaId: string;
  observaciones: string;
}): Promise<ResultadoCambioDeUnidad> {
  const { solicitudId, unidadActualId, unidadNuevaId, observaciones } = params;

  try {
    return await prisma.$transaction(async (tx) => {
      const cambio = await tx.solicitudTraslado.updateMany({
        where: { id: solicitudId, estado: "FINALIZADA", unidadOcupadaId: unidadActualId, fechaAlta: null },
        data: { unidadOcupadaId: unidadNuevaId },
      });
      if (cambio.count === 0) return { resultado: "ESTADO_CAMBIO" as const };

      const ocupa = await tx.unidadCuidados.updateMany({
        where: { id: unidadNuevaId, camasDisponibles: { gt: 0 } },
        data: { camasDisponibles: { decrement: 1 } },
      });
      if (ocupa.count === 0) throw new SinCamaAlCambiar();

      await tx.unidadCuidados.update({
        where: { id: unidadActualId },
        data: { camasDisponibles: { increment: 1 } },
      });
      await tx.registroBitacora.create({
        data: { solicitudId, evento: "CAMBIO_DE_UNIDAD", observaciones },
      });
      return { resultado: "CAMBIADA" as const };
    });
  } catch (error) {
    if (error instanceof SinCamaAlCambiar) return { resultado: "SIN_CAMA" };
    throw error;
  }
}
