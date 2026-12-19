"use client";

import "leaflet/dist/leaflet.css";
import { CircleMarker, MapContainer, Polyline, TileLayer, Tooltip } from "react-leaflet";
import type { PropsMapaTraslado } from "./mapa-traslado";

/**
 * El mapa en sí, con Leaflet y los mosaicos de OpenStreetMap (ADR 0013). Solo se
 * carga en el navegador: Leaflet usa `window` al importarse. Lo importa
 * `mapa-traslado.tsx` con `next/dynamic` y `ssr: false`.
 *
 * Los colores salen de los tokens (`stroke-primary`, `fill-card`…): Leaflet dibuja
 * en SVG y una clase CSS le gana a los atributos que Leaflet pone por defecto. La
 * clase va como prop `className` y no dentro de `pathOptions`: react-leaflet aplica
 * `pathOptions` con `setStyle`, que ignora la clase.
 * Marcadores vectoriales (CircleMarker) y no los íconos de imagen de Leaflet, que
 * se rompen con el bundler.
 */
export default function MapaLeaflet({ origen, destino, puntos }: PropsMapaTraslado) {
  const inicio: [number, number] = [origen.latitud, origen.longitud];
  const fin: [number, number] = [destino.latitud, destino.longitud];
  const extremos = [inicio, fin];
  const camino = puntos ?? extremos;

  return (
    <MapContainer
      bounds={extremos}
      boundsOptions={{ padding: [40, 40] }}
      scrollWheelZoom={false}
      className="h-72 w-full sm:h-80"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Polyline
        positions={camino}
        className="stroke-primary"
        pathOptions={{
          weight: 5,
          // Sin ruta por calles, la línea recta va punteada: es una referencia, no un camino.
          dashArray: puntos ? undefined : "8 10",
        }}
      />
      <CircleMarker center={inicio} radius={9} className="fill-card stroke-primary" pathOptions={{ weight: 3, fillOpacity: 1 }}>
        <Tooltip direction="top" permanent>
          Origen: {origen.nombre}
        </Tooltip>
      </CircleMarker>
      <CircleMarker center={fin} radius={9} className="fill-primary stroke-card" pathOptions={{ weight: 3, fillOpacity: 1 }}>
        <Tooltip direction="bottom" permanent>
          Destino: {destino.nombre}
        </Tooltip>
      </CircleMarker>
    </MapContainer>
  );
}
