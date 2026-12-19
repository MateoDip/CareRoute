# ADR 0013 — Mapa del traslado con Leaflet, OpenStreetMap y OSRM

**Estado:** aceptada
**Fecha:** 2026-12-18
**Decide:** Equipo (Mateo Duran, Nicolas Censi, Mateo Dip, Fernando Almansa)

---

## Contexto

La spec §1 promete sugerir el destino "basado en cercanía", y el equipo quiere ver en un mapa
el recorrido del traslado. Hasta ahora `CentroSalud.ubicacion` era solo texto (ADR 0002): no
había coordenadas, ni mapa, ni distancias.

Lo primero que se pidió fue "el recorrido de la ambulancia". Mostrar la posición **en vivo**
necesita que la tripulación mande su GPS, y antes poder asignar la tripulación, que no existe.
Inventar una posición sería un dato falso en un sistema clínico. Este ADR cubre la **ruta
prevista** entre los dos centros.

## Opciones consideradas

| Opción | A favor | En contra |
|---|---|---|
| A. Google Maps (mapa y rutas) | Mapas y tiempos muy buenos | Clave de API con facturación; un tercero más con datos de uso |
| B. Leaflet + mosaicos de OpenStreetMap + OSRM | Gratis, sin clave, abierto | El servidor público de OSRM es de demostración: sin garantías de disponibilidad ni para mucho tráfico |
| C. Solo la línea recta (haversine), sin servicio | Sin dependencias externas | No muestra el camino real ni el tiempo |

## Decisión

Elegimos **B, con C como respaldo**.

- **Coordenadas:** `CentroSalud.latitud` y `longitud`, opcionales (migración
  `20261218120000_coordenadas_de_los_centros`). Las carga el admin en el alta y la edición del
  centro. La migración y el seed cargan las de los centros de prueba: el HECA y el Centenario,
  con las publicadas por la Municipalidad de Rosario; el sanatorio de prueba, ficticio.
- **Mapa:** `react-leaflet` en un componente de cliente que se carga solo en el navegador
  (`next/dynamic`, `ssr: false`), con los mosaicos de OpenStreetMap y su atribución. Marcadores
  vectoriales con los tokens del sistema visual (`stroke-primary`, `fill-card`). Se importa
  `leaflet/dist/leaflet.css`: es la hoja de la librería, no CSS propio.
- **Ruta:** `lib/servicios/rutas.ts` llama a OSRM con timeout de 5 s, valida la respuesta con
  Zod y, ante cualquier falla, devuelve `null`. La ficha muestra entonces la línea recta
  punteada con la distancia calculada (`lib/distancia.ts`). La ruta se guarda un día en la
  caché de Next: entre dos centros casi no cambia.
- **Sin bloquear la ficha:** la tarjeta "Recorrido" es un Server Component asíncrono dentro de
  un `<Suspense>`, con su propio "Calculando el recorrido…".
- **Accesibilidad:** el mapa es un apoyo. Distancia, tiempo y nombres van escritos al lado, y el
  mapa es una región con nombre para el lector de pantalla.

## Consecuencias

- Dos dependencias nuevas: `leaflet` y `react-leaflet` (más `@types/leaflet`).
- Si el servidor público de OSRM no alcanza, se cambia `RUTAS_BASE_URL` por uno propio o pago,
  sin tocar el código.
- Pendientes: la distancia en el puntaje del ranking (HU03), un mapa con todos los centros y la
  posición en vivo de la ambulancia (necesita asignar tripulación y una fuente de GPS).
