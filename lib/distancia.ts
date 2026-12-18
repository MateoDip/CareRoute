/**
 * Distancias del mapa del traslado (ADR 0013). Funciones puras: sin red ni base.
 *
 * Cuando el servicio de rutas no responde, la ficha muestra la distancia en línea
 * recta entre los dos centros: la calcula `distanciaEnLineaRecta` (fórmula del
 * haversine, sobre una Tierra esférica de radio medio).
 */

export type Punto = { latitud: number; longitud: number };

const RADIO_TIERRA_METROS = 6_371_000;

const aRadianes = (grados: number) => (grados * Math.PI) / 180;

/** Distancia en metros entre dos puntos, en línea recta sobre la superficie. */
export function distanciaEnLineaRecta(a: Punto, b: Punto): number {
  const dLat = aRadianes(b.latitud - a.latitud);
  const dLng = aRadianes(b.longitud - a.longitud);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aRadianes(a.latitud)) * Math.cos(aRadianes(b.latitud)) * Math.sin(dLng / 2) ** 2;
  return 2 * RADIO_TIERRA_METROS * Math.asin(Math.sqrt(h));
}

/** "850 m" por debajo del kilómetro; "2,1 km" desde ahí (coma decimal, como en Argentina). */
export function formatearDistancia(metros: number): string {
  if (metros < 1000) return `${Math.round(metros / 10) * 10} m`;
  return `${(metros / 1000).toFixed(1).replace(".", ",")} km`;
}

/** "6 min", "1 h 05 min". Nunca menos de 1 minuto: una ruta de segundos se lee "1 min". */
export function formatearDuracion(segundos: number): string {
  const minutos = Math.max(1, Math.round(segundos / 60));
  if (minutos < 60) return `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  const resto = String(minutos % 60).padStart(2, "0");
  return `${horas} h ${resto} min`;
}
