"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

export type CentroEnMapa = { nombre: string; latitud: number; longitud: number };

export type PropsMapaTraslado = {
  origen: CentroEnMapa;
  destino: CentroEnMapa;
  /** El camino por calles como [latitud, longitud], o null para la línea recta. */
  puntos: [number, number][] | null;
};

/** Leaflet usa `window`: se carga solo en el navegador, con un esqueleto mientras tanto. */
const MapaLeaflet = dynamic(() => import("./mapa-leaflet"), {
  ssr: false,
  loading: () => <Skeleton className="h-72 w-full sm:h-80" />,
});

/**
 * El mapa del traslado (ADR 0013): el centro de origen, el de destino y el camino
 * entre los dos. Es de cliente porque el mapa se mueve y hace zoom; las props son
 * serializables (números y textos) y las arma el servidor.
 *
 * Es un apoyo visual: la misma información (desde, hacia, distancia y tiempo) va
 * escrita al lado, para quien no ve el mapa o usa lector de pantalla.
 */
export function MapaTraslado(props: PropsMapaTraslado) {
  return (
    <div
      role="region"
      aria-label={`Mapa del traslado, de ${props.origen.nombre} a ${props.destino.nombre}`}
      className="isolate overflow-hidden rounded-lg border"
    >
      <MapaLeaflet {...props} />
    </div>
  );
}
