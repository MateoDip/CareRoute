import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calcularRuta } from "./rutas";

/**
 * No se llama a OSRM de verdad: se reemplaza `fetch` por un doble. Lo que se
 * prueba es la regla del módulo (ADR 0013): ante cualquier falla devuelve null,
 * no lanza, y la respuesta buena se valida y se da vuelta a [latitud, longitud],
 * que es lo que espera el mapa (OSRM la manda como [longitud, latitud]).
 */

const HECA = { latitud: -32.952324, longitud: -60.669799 };
const CENTENARIO = { latitud: -32.938148, longitud: -60.664913 };

function respuestaOsrm(cuerpo: unknown, status = 200) {
  return new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });
}

const rutaBuena = {
  code: "Ok",
  routes: [
    {
      distance: 2_140,
      duration: 380,
      geometry: { coordinates: [[-60.669799, -32.952324], [-60.667, -32.945], [-60.664913, -32.938148]] },
    },
  ],
};

const fetchFalso = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchFalso);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchFalso.mockReset();
});

describe("calcularRuta", () => {
  it("devuelve distancia, duración y el camino como [latitud, longitud]", async () => {
    fetchFalso.mockResolvedValue(respuestaOsrm(rutaBuena));
    const ruta = await calcularRuta(HECA, CENTENARIO, "sol-1");
    expect(ruta).toEqual({
      distanciaMetros: 2_140,
      duracionSegundos: 380,
      puntos: [[-32.952324, -60.669799], [-32.945, -60.667], [-32.938148, -60.664913]],
    });
  });

  it("le pide a OSRM el tramo como longitud,latitud;longitud,latitud", async () => {
    fetchFalso.mockResolvedValue(respuestaOsrm(rutaBuena));
    await calcularRuta(HECA, CENTENARIO, "sol-1");
    expect(String(fetchFalso.mock.calls[0]?.[0])).toContain("/route/v1/driving/-60.669799,-32.952324;-60.664913,-32.938148");
  });

  it("si el servicio responde con error, devuelve null", async () => {
    fetchFalso.mockResolvedValue(respuestaOsrm({ code: "InvalidQuery" }, 400));
    expect(await calcularRuta(HECA, CENTENARIO, "sol-1")).toBeNull();
  });

  it("si no encuentra ruta (formato inesperado), devuelve null", async () => {
    fetchFalso.mockResolvedValue(respuestaOsrm({ code: "NoRoute", routes: [] }));
    expect(await calcularRuta(HECA, CENTENARIO, "sol-1")).toBeNull();
  });

  it("si no responde a tiempo (o no hay red), devuelve null y no lanza", async () => {
    fetchFalso.mockRejectedValue(new DOMException("tiempo agotado", "TimeoutError"));
    expect(await calcularRuta(HECA, CENTENARIO, "sol-1")).toBeNull();
  });
});
