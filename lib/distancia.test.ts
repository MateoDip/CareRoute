import { describe, expect, it } from "vitest";
import { distanciaEnLineaRecta, formatearDistancia, formatearDuracion } from "./distancia";

/**
 * Los valores esperados salen de la geografía, no del código: un grado de
 * latitud mide unos 111,2 km en cualquier lugar, y del HECA al Centenario hay
 * unos 1,6 km en línea recta (las dos coordenadas son las publicadas por la
 * Municipalidad de Rosario).
 */

const HECA = { latitud: -32.952324, longitud: -60.669799 };
const CENTENARIO = { latitud: -32.938148, longitud: -60.664913 };

describe("distanciaEnLineaRecta", () => {
  it("un grado de latitud mide unos 111,2 km", () => {
    const metros = distanciaEnLineaRecta({ latitud: 0, longitud: 0 }, { latitud: 1, longitud: 0 });
    expect(metros).toBeGreaterThan(111_000);
    expect(metros).toBeLessThan(111_400);
  });

  it("del HECA al Centenario hay alrededor de 1,6 km", () => {
    const metros = distanciaEnLineaRecta(HECA, CENTENARIO);
    expect(metros).toBeGreaterThan(1_500);
    expect(metros).toBeLessThan(1_700);
  });

  it("es la misma de ida y de vuelta, y cero en el mismo punto", () => {
    expect(distanciaEnLineaRecta(HECA, CENTENARIO)).toBeCloseTo(distanciaEnLineaRecta(CENTENARIO, HECA));
    expect(distanciaEnLineaRecta(HECA, HECA)).toBe(0);
  });
});

describe("formatearDistancia", () => {
  it("por debajo del kilómetro, en metros redondeados a la decena", () => {
    expect(formatearDistancia(847)).toBe("850 m");
  });

  it("desde el kilómetro, en km con coma decimal", () => {
    expect(formatearDistancia(1_000)).toBe("1,0 km");
    expect(formatearDistancia(2_149)).toBe("2,1 km");
  });
});

describe("formatearDuracion", () => {
  it("en minutos, nunca menos de uno", () => {
    expect(formatearDuracion(20)).toBe("1 min");
    expect(formatearDuracion(370)).toBe("6 min");
  });

  it("desde la hora, horas y minutos con dos dígitos", () => {
    expect(formatearDuracion(3_900)).toBe("1 h 05 min");
  });
});
