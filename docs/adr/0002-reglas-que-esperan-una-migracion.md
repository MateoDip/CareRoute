# ADR 0002 — Reglas que esperan una migración

**Estado:** aceptada (revisada el 2026-09-29)
**Fecha:** 2026-09-22
**Decide:** equipo CareRoute

---

## Contexto

Al implementar las reglas de negocio en `lib/` y conectarlas a los handlers,
cuatro reglas no se pudieron resolver con código solamente: la regla existe en
la spec, pero el modelo de datos no tiene dónde guardar la información que la regla
necesita. Implementarlas "como se pueda" significaría inventar datos o dejar la
regla a medias, que es peor que no tenerla porque parece cumplida.

| Regla | Dónde aplica | Qué falta en el modelo |
|---|---|---|
| Verificar que el equipamiento que necesita el paciente esté `OPERATIVO` en el destino (HU04) | `app/api/solicitudes/[id]/aprobacion/route.ts` | No hay relación entre `SolicitudTraslado` y `TipoRecurso`: no se sabe qué equipamiento pide cada paciente |
| Incorporar la distancia al centro de origen en el puntaje (HU03) | `lib/scoring-hospitales.ts` | `CentroSalud.ubicacion` es texto libre, no coordenadas |
| Auditar la corrección manual de la urgencia sugerida por la IA (spec §6, regla 2) | `app/api/solicitudes/[id]/evaluacion/route.ts` | `EvaluacionTriaje` guarda un solo nivel: no distingue el sugerido del confirmado |
| Registrar eventos en la bitácora y las transiciones a `EN_CURSO` / `FINALIZADA` | `app/api/solicitudes/[id]/bitacora/route.ts` | No es una regla de validación sino una funcionalidad nueva (seguimiento), que no está en el contrato de `docs/api.md` |

## Opciones consideradas

| Opción | A favor | En contra |
|---|---|---|
| A. Implementar con lo que hay (p. ej. pedir el equipamiento en el body) | Se borran los TODO | El cliente podría mentir sobre lo que necesita el paciente, que es exactamente lo que el diseño de la API evita |
| B. Hacer las migraciones en el mismo PR que las reglas | Las reglas quedan completas | Mezcla un cambio de modelo con el trabajo de validación; un PR demasiado grande para revisar |
| C. Postergar con decisión escrita | El PR de las reglas queda acotado; la deuda queda visible y justificada | Las reglas siguen sin cumplirse hasta la migración |

## Decisión

Elegimos **C**.

Porque las cuatro dependen de un cambio de modelo, y un cambio de modelo merece su
propio PR y su propia migración versionada.

## Consecuencias

- Los comentarios del código apuntan a este ADR en lugar de a un TODO.
- La regla §6.2 figura en el catálogo de errores de `docs/api.md` con capa
  "postergada", para que no quede como un caso de error sin fila.
- Migraciones pendientes: (1) `SolicitudTraslado` ↔ `TipoRecurso` requerido,
  (2) latitud y longitud en `CentroSalud`, (3) `nivelUrgenciaConfirmado` en
  `EvaluacionTriaje` más un evento de bitácora para la corrección manual.
- Si alguna de estas reglas pasa a ser obligatoria para una entrega antes de que
  exista la migración, se revisa esta decisión.

## Revisión 2026-09-29

- La migración `20260929230000_timestamps_nn_tripulacion_rls` agregó
  `EvaluacionTriaje.origenNivel` (IA o MANUAL): ya queda registrado si el nivel lo
  sugirió la IA o lo eligió el médico. Lo que sigue pendiente de la regla §6.2 es la
  **corrección posterior** de un nivel ya sugerido (guardar sugerido y confirmado por
  separado), que necesita un endpoint nuevo.
- Siguen pendientes: equipamiento requerido por solicitud y coordenadas de los centros.

## Revisión 2026-11-16

- Las transiciones a `EN_CURSO` y `FINALIZADA` ya tienen endpoints (`POST /inicio` y
  `POST /finalizacion`) y botones en la ficha, y cada una registra su evento en la
  bitácora. Quién marca cada una quedó decidido en el ADR 0011. No hizo falta migración:
  el modelo ya tenía los estados y la tabla `RegistroBitacora`.
- Sigue pendiente registrar en la bitácora los eventos intermedios del traslado (salida de
  la base, llegada al origen, complicaciones), que dependen de la tripulación.

## Revisión 2026-11-17

- La migración `20261116200000_cama_ocupada_alta_y_pase_de_unidad` sumó la cama que ocupa
  cada derivación, el alta y el pase de unidad (regla 7, ADR 0012). No resuelve ninguna de
  las tres reglas de esta lista: es una regla nueva.
- Siguen pendientes, y quedan para después del Parcial II:
  - **Coordenadas de los centros** (latitud y longitud): son la base de la distancia en el
    ranking (HU03) y de un mapa con los centros y el traslado. La spec §1 promete "cercanía"
    y todavía no está.
  - **Equipamiento requerido por solicitud** (HU04).
  - **Corrección posterior del nivel de urgencia** (regla 2): guardar sugerido y confirmado
    por separado.
  - **Eventos intermedios de la bitácora** (salida de la base, llegada al origen,
    complicaciones), que dependen de asignar tripulación.

## Revisión 2026-12-18

- La migración `20261218120000_coordenadas_de_los_centros` agregó latitud y longitud a
  `CentroSalud`, con el mapa del traslado en la ficha (ADR 0013).
- Con las coordenadas ya se puede incorporar la **distancia al puntaje del ranking** (HU03):
  queda pendiente, igual que el equipamiento requerido, la corrección del nivel de urgencia,
  los eventos intermedios de la bitácora y la posición en vivo de la ambulancia.
