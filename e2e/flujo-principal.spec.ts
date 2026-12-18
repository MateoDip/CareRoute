import { devices, expect, test } from "@playwright/test";
import { sesionDe } from "./sesiones";

/**
 * El flujo principal de docs/spec.md §5, de punta a punta, como lo usan dos
 * personas (clase 13).
 *
 * Una prueba larga y no seis cortas: los errores importan en las costuras entre
 * pantallas. Cada `test.step` es un paso de la spec, así el reporte dice cuál
 * falló. Los valores esperados salen de la spec y de los criterios de
 * aceptación, no del código.
 *
 * El derivante usa un teléfono (RNF02: se deriva desde la guardia) y el receptor
 * una computadora. Se busca como busca una persona: por rol, etiqueta y texto.
 * Eso también comprueba la accesibilidad (htmlFor, legend, nombres de botones).
 *
 * Casos de error en el medio: el DNI vacío (HU01), la IA que no responde (HU02,
 * spec §8): .env.e2e apunta OpenAI a una ruta que no existe, y el pase a una
 * unidad sin camas (regla 7): el Centenario no tiene guardia.
 */

const DNI = "30123456";
const DNI_EN_PANTALLA = "DNI 30.123.456";
const DESTINO = "Hospital Provincial del Centenario";

test("flujo principal: del DNI del paciente a su alta en el centro de destino", async ({ browser }) => {
  const telefono = await browser.newContext({
    ...devices["Pixel 7"],
    storageState: sesionDe("derivante"),
  });
  const computadora = await browser.newContext({ storageState: sesionDe("receptor") });
  const derivante = await telefono.newPage();
  const receptor = await computadora.newPage();
  let fichaUrl = "";

  await test.step("1. el derivante crea la solicitud con el DNI (HU01), y sin DNI no avanza", async () => {
    await derivante.goto("/");
    await derivante.getByRole("link", { name: "Nueva solicitud" }).click();

    // Caso de error de HU01: falta un campo obligatorio → se señala el campo.
    await derivante.getByRole("button", { name: "Crear solicitud" }).click();
    await expect(derivante.getByText("Completá este campo")).toBeVisible();
    await expect(derivante.getByLabel("DNI del paciente")).toHaveAttribute("aria-invalid", "true");

    await derivante.getByLabel("DNI del paciente").fill(DNI);
    await derivante.getByRole("button", { name: "Crear solicitud" }).click();

    await expect(derivante.getByRole("heading", { level: 1, name: DNI_EN_PANTALLA })).toBeVisible();
    await expect(derivante.getByText("Pendiente", { exact: true })).toBeVisible();
    fichaUrl = derivante.url();
  });

  await test.step("2. carga los signos vitales; la IA no responde y elige el nivel a mano (HU02)", async () => {
    await derivante.getByRole("link", { name: "Cargar triaje" }).click();
    await derivante.getByLabel("Frecuencia cardíaca (lpm)").fill("128");
    await derivante.getByLabel("Presión sistólica (mmHg)").fill("85");
    await derivante.getByLabel("Presión diastólica (mmHg)").fill("50");
    await derivante.getByRole("button", { name: "Guardar triaje" }).click();

    // Caso de error de HU02: avisa que no hubo conexión y no pierde los signos vitales.
    await expect(derivante.getByRole("alert").filter({ hasText: "No se pudo guardar" })).toContainText(
      "La IA no respondió",
    );
    await expect(derivante.getByLabel("Frecuencia cardíaca (lpm)")).toHaveValue("128");

    await derivante.getByRole("radio", { name: "Crítico" }).check();
    await derivante.getByRole("button", { name: "Guardar triaje" }).click();

    await expect(derivante.getByText("Evaluando", { exact: true })).toBeVisible();
    await expect(derivante.getByText("Nivel crítico")).toBeVisible();
    await expect(derivante.getByText("elegido por el médico")).toBeVisible();
  });

  await test.step("3. ve el ranking: solo centros con cama UTI libre, sin el propio (HU03, regla 1)", async () => {
    await derivante.getByRole("link", { name: "Ver ranking y elegir destino" }).click();
    await expect(derivante.getByText("el paciente necesita una cama de UTI")).toBeVisible();

    await expect(derivante.getByRole("radio", { name: new RegExp(DESTINO) })).toBeVisible();
    // El sanatorio tiene 0 camas UTI y el HECA es el origen: ninguno puede aparecer.
    await expect(derivante.getByRole("radio", { name: /Sin Camas UTI/ })).toHaveCount(0);
    await expect(derivante.getByRole("radio", { name: /Clemente Álvarez/ })).toHaveCount(0);
  });

  await test.step("4. elige el destino del ranking, ve el recorrido y espera la aprobación (HU04)", async () => {
    await derivante.getByRole("radio", { name: new RegExp(DESTINO) }).check();
    await derivante.getByRole("button", { name: "Confirmar destino" }).click();

    await expect(derivante.getByText("Esperando que el centro de destino la apruebe")).toBeVisible();
    // exact: el nombre también aparece en el cartel del mapa ("Destino: …").
    await expect(derivante.getByText(DESTINO, { exact: true })).toBeVisible();

    // El recorrido del traslado en el mapa (ADR 0013). En las pruebas el servicio de
    // rutas no responde (.env.e2e), así que va la línea recta: del HECA al Centenario
    // hay unos 1,6 km (coordenadas publicadas por la Municipalidad de Rosario).
    await expect(derivante.getByRole("heading", { name: "Recorrido" })).toBeVisible();
    await expect(derivante.getByText("1,6 km en línea recta")).toBeVisible();
    await expect(derivante.getByRole("region", { name: /Mapa del traslado/ })).toBeVisible();
  });

  await test.step("5. el receptor la ve entre sus entrantes y la aprueba: se reserva la cama (HU06, HU04)", async () => {
    await receptor.goto("/");
    await receptor
      .getByRole("navigation", { name: "Principal" })
      .getByRole("link", { name: "Entrantes" })
      .click();
    await expect(receptor.getByRole("heading", { level: 1, name: "Solicitudes entrantes" })).toBeVisible();

    await receptor.getByRole("link", { name: new RegExp(DNI_EN_PANTALLA) }).click();
    await expect(receptor.getByRole("heading", { level: 1, name: DNI_EN_PANTALLA })).toBeVisible();
    await receptor.getByRole("button", { name: "Aprobar y reservar cama" }).click();

    await expect(receptor.getByText("Aprobada: la cama está reservada")).toBeVisible();
    // Queda la fecha y hora de la decisión.
    await expect(receptor.getByText("Todavía no", { exact: true })).toHaveCount(0);
  });

  await test.step("6. el derivante ve la aprobación y ya no puede cancelarla (HU07, regla 3)", async () => {
    await derivante.goto(fichaUrl);
    await expect(derivante.getByText("La aprobó el centro de destino")).toBeVisible();
    await expect(derivante.getByRole("button", { name: "Rechazar derivación" })).toHaveCount(0);
    // La tripulación todavía no tiene pantalla para asignarla; la bitácora sí se ve.
    await expect(derivante.getByRole("heading", { name: "Bitácora del traslado" })).toBeVisible();
  });

  await test.step("7. el derivante marca la salida del paciente: el traslado queda en curso (HU07, ADR 0011)", async () => {
    await derivante.getByRole("button", { name: "Iniciar traslado" }).click();
    // Pide confirmar antes: desde EN_CURSO la derivación ya no se puede rechazar.
    await derivante.getByRole("button", { name: "Sí, iniciar traslado" }).click();

    await expect(derivante.getByText("En curso", { exact: true })).toBeVisible();
    await expect(derivante.getByText("El centro de destino marca la llegada")).toBeVisible();
    await expect(derivante.getByText("Paciente a bordo")).toBeVisible();
    // La llegada no la marca el origen.
    await expect(derivante.getByRole("button", { name: "Marcar llegada del paciente" })).toHaveCount(0);
  });

  await test.step("8. el receptor marca la llegada: el traslado termina (HU07, ADR 0011)", async () => {
    await receptor.reload();
    await expect(receptor.getByText("Cuando llegue, marcá la llegada")).toBeVisible();
    await receptor.getByRole("button", { name: "Marcar llegada del paciente" }).click();
    await receptor.getByRole("button", { name: "Sí, marcar llegada del paciente" }).click();

    await expect(receptor.getByText("Llegó al centro de destino")).toBeVisible();
    await expect(receptor.getByRole("button", { name: "Marcar llegada del paciente" })).toHaveCount(0);
    // Regla 7: queda internado en la cama que se reservó al aprobar (UTI, por ser crítico).
    await expect(receptor.getByText("El paciente está internado en UTI")).toBeVisible();
  });

  await test.step("9. el receptor lo pasa a sala común; a guardia no, porque no hay camas (regla 7)", async () => {
    // Caso de error: el Centenario no tiene camas de guardia → no se mueve nada.
    await receptor.getByLabel("Pasar a la unidad").selectOption({ label: "Guardia" });
    await receptor.getByRole("button", { name: "Pasar a otra unidad" }).click();
    await expect(receptor.getByRole("alert").filter({ hasText: "No se pudo guardar" })).toContainText(
      "Capacidad agotada",
    );
    await expect(receptor.getByText("El paciente está internado en UTI")).toBeVisible();

    await receptor.getByLabel("Pasar a la unidad").selectOption({ label: "Sala común" });
    await receptor.getByRole("button", { name: "Pasar a otra unidad" }).click();

    await expect(receptor.getByText("El paciente está internado en Sala común")).toBeVisible();
    await expect(receptor.getByText("Pasó a otra unidad")).toBeVisible();
    await expect(receptor.getByText("De UTI a Sala común")).toBeVisible();
  });

  await test.step("10. el receptor le da el alta: la cama vuelve a quedar libre (regla 7)", async () => {
    await receptor.getByRole("button", { name: "Dar de alta" }).click();
    await receptor.getByRole("button", { name: "Sí, dar de alta" }).click();

    await expect(receptor.getByText("Alta del paciente")).toBeVisible();
    await expect(receptor.getByText("El traslado terminó. No hay nada pendiente.")).toBeVisible();
    await expect(receptor.getByRole("button", { name: "Dar de alta" })).toHaveCount(0);
  });

  await telefono.close();
  await computadora.close();
});
