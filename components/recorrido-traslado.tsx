import { MapaTraslado } from "@/components/mapa-traslado";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { distanciaEnLineaRecta, formatearDistancia, formatearDuracion } from "@/lib/distancia";
import { calcularRuta } from "@/lib/servicios/rutas";

type Centro = { nombre: string; latitud: number | null; longitud: number | null };

type Props = {
  solicitudId: string;
  origen: Centro;
  destino: Centro;
};

/**
 * Tarjeta "Recorrido" de la ficha (ADR 0013): de qué centro a qué centro va el
 * paciente, por dónde, cuántos km y cuánto tiempo estimado, con el mapa.
 *
 * Server Component asíncrono: pide la ruta a OSRM (lib/servicios/rutas.ts). La
 * ficha la envuelve en <Suspense>, así el resto de la pantalla no espera al
 * servicio. Si el servicio falla, muestra la línea recta con su distancia: el
 * mapa es accesorio y nunca rompe la ficha.
 *
 * Es la ruta prevista entre los dos centros, no la posición en vivo de la
 * ambulancia: para eso haría falta que la tripulación mande su GPS (pendiente).
 */
export async function RecorridoTraslado({ solicitudId, origen, destino }: Props) {
  const encabezado = (
    <CardHeader>
      <CardTitle as="h2" className="text-lg">
        Recorrido
      </CardTitle>
      <CardDescription>Ruta prevista entre el centro de origen y el de destino.</CardDescription>
    </CardHeader>
  );

  if (origen.latitud === null || origen.longitud === null || destino.latitud === null || destino.longitud === null) {
    const sinUbicacion = [origen, destino]
      .filter((centro) => centro.latitud === null || centro.longitud === null)
      .map((centro) => centro.nombre)
      .join(" y ");
    return (
      <Card>
        {encabezado}
        <CardContent>
          <p className="text-muted-foreground">
            Falta la ubicación de {sinUbicacion}. El administrador la carga en Centros (latitud y
            longitud) y el mapa aparece acá.
          </p>
        </CardContent>
      </Card>
    );
  }

  const puntoOrigen = { nombre: origen.nombre, latitud: origen.latitud, longitud: origen.longitud };
  const puntoDestino = { nombre: destino.nombre, latitud: destino.latitud, longitud: destino.longitud };
  const ruta = await calcularRuta(puntoOrigen, puntoDestino, solicitudId);

  return (
    <Card>
      {encabezado}
      <CardContent className="flex flex-col gap-4">
        <p>
          {ruta ? (
            <>
              <span className="font-semibold">{formatearDistancia(ruta.distanciaMetros)} por calles</span>
              <span className="text-muted-foreground">
                {" "}
                · unos {formatearDuracion(ruta.duracionSegundos)} en auto, estimados
              </span>
            </>
          ) : (
            <>
              <span className="font-semibold">
                {formatearDistancia(distanciaEnLineaRecta(puntoOrigen, puntoDestino))} en línea recta
              </span>
              <span className="text-muted-foreground"> · no se pudo calcular la ruta por calles</span>
            </>
          )}
        </p>
        <MapaTraslado origen={puntoOrigen} destino={puntoDestino} puntos={ruta?.puntos ?? null} />
      </CardContent>
    </Card>
  );
}
