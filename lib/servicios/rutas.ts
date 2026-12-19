import { z } from "zod";
import type { Punto } from "../distancia";

/**
 * Único punto de contacto con el servicio de rutas (ADR 0013): OSRM, el motor de
 * ruteo abierto sobre los mapas de OpenStreetMap. Calcula el camino por calles
 * entre el centro de origen y el de destino, con su distancia y tiempo estimado.
 *
 * Las reglas del módulo de servicio externo (AGENTS.md §2.6):
 *  1. Timeout siempre (`AbortSignal.timeout`).
 *  2. Devuelve, no lanza: ante cualquier falla, `null`. La ficha muestra entonces
 *     la línea recta entre los dos centros, con su distancia calculada.
 *  3. La dirección del servicio vive acá (`RUTAS_BASE_URL`, solo servidor). No
 *     lleva credencial: el servidor público de OSRM no la pide.
 *  4. Loguea la falla con el id de la solicitud, nunca datos del paciente. A OSRM
 *     solo viajan las coordenadas de los dos centros.
 *
 * Es accesorio: sin rutas, la derivación funciona igual (spec §8.3).
 */

const TIMEOUT_MS = 5_000;
const URL_POR_DEFECTO = "https://router.project-osrm.org";
/** La ruta entre dos centros casi no cambia: Next la guarda un día y no la vuelve a pedir. */
const CACHE_SEGUNDOS = 60 * 60 * 24;

export type Ruta = {
  distanciaMetros: number;
  duracionSegundos: number;
  /** El camino por calles, como [latitud, longitud], listo para el mapa. */
  puntos: [number, number][];
};

/** La parte de la respuesta de OSRM que usamos (geometría en GeoJSON: [longitud, latitud]). */
const respuestaOsrmSchema = z.object({
  code: z.literal("Ok"),
  routes: z
    .array(
      z.object({
        distance: z.number().nonnegative(),
        duration: z.number().nonnegative(),
        geometry: z.object({
          coordinates: z.array(z.tuple([z.number(), z.number()])).min(2),
        }),
      }),
    )
    .min(1),
});

/**
 * La ruta en auto entre dos centros, o `null` si el servicio falla, tarda más de
 * TIMEOUT_MS o responde con un formato inesperado.
 */
export async function calcularRuta(origen: Punto, destino: Punto, solicitudId: string): Promise<Ruta | null> {
  const base = process.env.RUTAS_BASE_URL ?? URL_POR_DEFECTO;
  const tramo = `${origen.longitud},${origen.latitud};${destino.longitud},${destino.latitud}`;

  try {
    const respuesta = await fetch(`${base}/route/v1/driving/${tramo}?overview=full&geometries=geojson`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: CACHE_SEGUNDOS },
    });
    if (!respuesta.ok) {
      console.error("rutas: el servicio respondió con error", { solicitudId, status: respuesta.status });
      return null;
    }

    const cuerpo = respuestaOsrmSchema.safeParse(await respuesta.json());
    if (!cuerpo.success) {
      console.error("rutas: respuesta con formato inesperado", { solicitudId });
      return null;
    }

    const [ruta] = cuerpo.data.routes;
    if (!ruta) return null;
    return {
      distanciaMetros: ruta.distance,
      duracionSegundos: ruta.duration,
      puntos: ruta.geometry.coordinates.map(([longitud, latitud]) => [latitud, longitud]),
    };
  } catch (error) {
    // Timeout, DNS, conexión rechazada: el servicio no está. No es un bug nuestro.
    console.error("rutas: el servicio no respondió", {
      solicitudId,
      error: error instanceof Error ? error.name : "desconocido",
    });
    return null;
  }
}
