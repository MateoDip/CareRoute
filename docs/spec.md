# Especificación del sistema

> Este documento **es** el relevamiento de requerimientos del proyecto (eje metodológico, clase 2).
> Se completa en la clase 2 y se mantiene actualizado todo el cuatrimestre.
> Regla práctica: si una funcionalidad no está acá, no se implementa.

## 1. El problema

**Para quién:** Para los médicos de guardia y coordinadores de derivación de centros de salud.
**Qué hace hoy sin el sistema:** Buscan camas disponibles llamando por teléfono a distintos hospitales uno por uno o mandando mensajes por grupos de WhatsApp, perdiendo tiempo crítico.
**Qué mejora:** Centraliza la disponibilidad de camas en tiempo real y sugiere el mejor destino basado en cercanía y urgencia clínica.

## 2. Roles

La matriz completa de permisos por endpoint está en [`docs/api.md`](./api.md#matriz-de-permisos).

| Rol | Quién es | Qué puede hacer que el otro no |
|---|---|---|
| **Admin** | Encargado de configurar el sistema. | Da de alta, edita y da de baja `CentroSalud`, asigna rol y centro a cada `Usuario`, y puede corregir las camas de cualquier unidad. No participa del flujo clínico de derivaciones. |
| **Médico Derivante** | Profesional en el hospital de origen con un paciente crítico. | Crea la `SolicitudTraslado`, registra la `EvaluacionTriaje` y elige el centro de destino del ranking. |
| **Médico Receptor** | Profesional en el hospital de destino (ej. jefe de UTI). | Aprueba o rechaza las derivaciones que le propusieron, pasa de unidad y da el alta a los pacientes internados, y corrige las camas de las `UnidadCuidados` de su `CentroSalud`. |

## 3. Entidades

Los sustantivos que aparecen en las historias de usuario. De acá sale el modelo de datos
(`prisma/schema.prisma`). Siete entidades del dominio, sin contar `Usuario`.

| Entidad | Qué representa | Se relaciona con |
|---|---|---|
| **CentroSalud** | Establecimiento médico con su nivel de complejidad, su dirección y sus coordenadas (latitud y longitud, opcionales, para el mapa del traslado). | Usuario, UnidadCuidados, RecursoEspecializado, SolicitudTraslado |
| **UnidadCuidados** | Área de internación (UTI, UCO, sala común, guardia) y sus camas libres. Una por tipo en cada centro. | CentroSalud, SolicitudTraslado (los pacientes que ocupan una cama) |
| **RecursoEspecializado** | Equipamiento puntual (respirador, monitor…) y su estado operativo. | CentroSalud |
| **SolicitudTraslado** | La derivación: vincula al centro de origen con el de destino y lleva el estado. El paciente se identifica por DNI dentro de la solicitud (no hay entidad Paciente: los datos clínicos son del episodio, no de la persona). | CentroSalud (origen y destino), UnidadCuidados (la cama reservada u ocupada, regla 7), EvaluacionTriaje, AsignacionTripulacion, RegistroBitacora |
| **EvaluacionTriaje** | Signos vitales, nivel de urgencia y de dónde salió ese nivel (IA o manual). | SolicitudTraslado |
| **TripulacionMedica** | Ambulancia y paramédico responsable. Hace muchos traslados. | AsignacionTripulacion, RegistroBitacora |
| **AsignacionTripulacion** | Qué tripulación se asignó a qué traslado y cuándo. Es la tabla intermedia de la N-N. | SolicitudTraslado, TripulacionMedica |
| **RegistroBitacora** | Eventos cronológicos del trayecto (salida, llegada, complicaciones). | SolicitudTraslado, TripulacionMedica |

Además, **Usuario** (email, nombre, rol y centro) pertenece a un `CentroSalud`; el admin
puede no tener centro.

Todas las tablas tienen `creadaEn` y `actualizadaEn` (salvo `RegistroBitacora`, que es un
log inmutable y solo tiene `creadaEn`, y `SolicitudTraslado`, donde `fechaSolicitud`
cumple el papel de `creadaEn`).

### Cardinalidades y reglas de borrado

| Relación | Cardinalidad | `onDelete` | Por qué |
|---|---|---|---|
| CentroSalud → Usuario | 1 a N (el centro es opcional) | `Restrict` | No se da de baja un centro con médicos vinculados: primero se los reasigna. |
| CentroSalud → UnidadCuidados | 1 a N | `Cascade` | Si el centro se da de baja, su inventario de camas se va con él. |
| CentroSalud → RecursoEspecializado | 1 a N | `Cascade` | Ídem, el equipamiento. |
| CentroSalud → SolicitudTraslado (origen) | 1 a N | `Restrict` | El historial de derivaciones es inmutable. |
| CentroSalud → SolicitudTraslado (destino) | 1 a N (el destino es opcional hasta que se elige) | `Restrict` | Ídem. |
| SolicitudTraslado → EvaluacionTriaje | 1 a 1 (opcional) | `Cascade` | Sin la solicitud, sus signos vitales pierden sentido. |
| UnidadCuidados → SolicitudTraslado (cama ocupada) | 1 a N (opcional: null hasta aprobar y después del alta) | `Restrict` | Regla 7: no se borra una unidad con un paciente que ocupa una de sus camas. |
| **SolicitudTraslado ↔ TripulacionMedica** | **N a N**, vía `AsignacionTripulacion` | `Restrict` en los dos lados | Una tripulación hace muchos traslados y un traslado largo puede necesitar más de una (relevo). La intermedia es entidad porque tiene dato propio: `asignadaEn`. Nunca se borra un viaje realizado. |
| SolicitudTraslado → RegistroBitacora | 1 a N | `Restrict` | Log de auditoría: no se borra nunca. |
| TripulacionMedica → RegistroBitacora | 1 a N (opcional) | `Restrict` | Ídem. |

Índices: toda FK por la que se filtra tiene `@@index` (`centroSaludId`, `centroOrigenId`,
`centroDestinoId`, `solicitudId`, `tripulacionMedicaId`, `unidadOcupadaId`). `UnidadCuidados`
tiene el índice único `(centroSaludId, tipo)`: una unidad por tipo en cada centro (regla 7). La clave compuesta de
`AsignacionTripulacion` ya indexa `solicitudId`. `SolicitudTraslado` tiene además el índice
único `(centroOrigenId, pacienteDniActivo)` de la regla 6. Las mediciones con 50.000
solicitudes están en [`docs/rendimiento.md`](./rendimiento.md).

## 4. Historias de usuario

Formato: **Como** <rol>, **quiero** <acción>, **para** <beneficio>. Cada historia lleva
sus criterios de aceptación con el formato *Dado / Cuando / Entonces* y al menos un caso
de error. Los identificadores (HU01…HU07) son los que usan el código, `docs/api.md` y el
README.

### HU01 — Iniciar solicitud de derivación
**Como** médico derivante, **quiero** registrar al paciente y sus signos vitales, **para** iniciar la derivación con la información clínica completa.

- [x] **Dado** que el médico tiene centro asignado, **cuando** envía el DNI del paciente, **entonces** el sistema crea una `SolicitudTraslado` `PENDIENTE` vinculada a su `CentroSalud` de origen.
- [x] **Caso de error:** **dado** que falta un campo obligatorio (ej. presión arterial), **cuando** intenta avanzar, **entonces** el sistema bloquea la acción, señala el campo faltante y mantiene lo ya cargado.
- [x] **Caso de error (regla 6):** **dado** que el paciente ya tiene una derivación abierta desde mi centro, **cuando** inicio otra con su DNI (o la inicio dos veces a la vez), **entonces** el sistema guarda una sola, me avisa que ya hay una abierta y me lleva a esa.

### HU02 — Sugerencia de urgencia por IA
**Como** médico derivante, **quiero** que el sistema sugiera un nivel de urgencia a partir de los signos vitales, **para** decidir la derivación más rápido.

- [x] **Dado** que el médico cargó los signos vitales, **cuando** los envía sin elegir nivel, **entonces** el sistema muestra un nivel sugerido (Bajo, Medio, Alto, Crítico) en menos de 10 segundos y registra que lo sugirió la IA.
- [x] **Caso de error:** **dado** que el servicio de IA falla o demora más de 10 segundos, **cuando** el médico envía la evaluación, **entonces** el sistema le avisa que no hubo conexión y le permite elegir el nivel manualmente, sin perder los signos vitales.

### HU03 — Ver ranking de hospitales
**Como** médico derivante, **quiero** ver los hospitales que pueden recibir al paciente ordenados por conveniencia, **para** elegir el destino sin llamar uno por uno.

- [x] **Dado** que la solicitud tiene triaje, **cuando** el médico pide el ranking, **entonces** ve solo los centros (distintos del suyo) con al menos una cama libre del tipo que requiere la urgencia, ordenados por puntaje.
- [x] **Caso de error:** **dado** que la solicitud todavía no tiene triaje, **cuando** pide el ranking, **entonces** el sistema le indica que primero tiene que registrar la evaluación.

### HU04 — Confirmar la derivación
**Como** médico derivante, **quiero** elegir el destino desde el ranking y que el receptor de ese hospital lo confirme, **para** que la decisión final la tomen profesionales con la disponibilidad real.

- [x] **Dado** que el derivante eligió un centro del ranking, **cuando** el médico receptor de ese centro confirma, **entonces** la solicitud pasa a "Aprobada", se reserva la cama y se registra la fecha y hora de la decisión.
- [x] **Caso de error:** **dado** que la unidad requerida del destino se queda sin camas en el instante exacto de la elección o de la confirmación, **cuando** se intenta, **entonces** el sistema cancela la asignación, muestra "Capacidad agotada" con los tipos de cama que sí quedan y recarga el ranking.

### HU05 — Actualizar disponibilidad de camas
**Como** médico receptor, **quiero** actualizar las camas disponibles de mi unidad, **para** que los centros derivantes sepan si pueden enviarme pacientes.

- [x] **Dado** que un paciente ingresa o es dado de alta, **cuando** el receptor modifica el número de camas, **entonces** la capacidad de la `UnidadCuidados` se actualiza de inmediato en el ranking.
- [x] **Caso de error:** **dado** que el receptor ingresa un número negativo, **cuando** guarda, **entonces** el sistema rechaza el cambio e indica que el valor debe ser cero o mayor.

### HU06 — Recibir notificación de traslado
**Como** médico receptor, **quiero** ver las derivaciones que me propusieron y las que ya aprobé, **para** preparar cama y equipamiento a tiempo.

- [x] **Dado** que un derivante eligió mi centro, **cuando** abro mis derivaciones entrantes, **entonces** la veo como pendiente de respuesta; y una vez aprobada, como traslado a preparar.
- [x] **Caso de error:** **dado** que la derivación fue asignada a otro centro, **cuando** intento abrirla por su id, **entonces** el sistema responde que no existe (no revela derivaciones ajenas).

### HU07 — Seguir el estado del traslado
**Como** médico del centro de origen o de destino, **quiero** ver el estado de la derivación, la tripulación asignada y su bitácora, **para** saber en qué punto está el traslado.

- [x] **Dado** que mi centro es origen o destino, **cuando** abro la solicitud, **entonces** veo su estado, el triaje, la tripulación asignada y los eventos de bitácora en orden.
- [x] **Dado** que la derivación está aprobada y soy el derivante del origen, **cuando** el paciente sale, **entonces** marco el inicio del traslado: pasa a `EN_CURSO` y queda "Paciente a bordo" en la bitácora.
- [x] **Dado** que el traslado está en curso y soy el receptor del destino, **cuando** el paciente llega, **entonces** marco la llegada: pasa a `FINALIZADA`, queda "Llegó al centro de destino" en la bitácora y el paciente se puede volver a derivar.
- [x] **Caso de error:** **dado** que la solicitud es de otro centro, **cuando** intento abrirla, **entonces** el sistema responde que no existe.
- [x] **Caso de error (regla 7):** **dado** que soy el receptor, **cuando** intento marcar la salida del paciente (o soy el derivante y quiero marcar la llegada), **entonces** el sistema no me deja: cada centro marca lo que ve.

## 5. Flujo principal

El recorrido que da valor al sistema (no un ABM):

1. El **médico derivante** crea la `SolicitudTraslado` con el DNI del paciente (HU01).
2. Carga los signos vitales; la IA sugiere el nivel de urgencia o el médico lo elige a mano (HU02). La solicitud pasa a `EVALUANDO`.
3. El sistema muestra el ranking de centros con cama del tipo requerido (HU03).
4. El derivante **elige el destino** del ranking (HU04).
5. El **médico receptor** de ese centro la ve entre sus entrantes (HU06) y **la aprueba**: se reserva la cama, pasa a `APROBADA` y queda la fecha y hora (HU04).
6. Se asigna una `TripulacionMedica` y el traslado se sigue por su estado y la bitácora (HU07): el **derivante** marca la salida del paciente (`EN_CURSO`) y el **receptor**, su llegada (`FINALIZADA`), que cierra la derivación.
7. El paciente queda **internado** en la cama que se reservó al aprobar. El **receptor** puede pasarlo a otra unidad (por ejemplo, de UTI a sala común: libera una cama y ocupa otra) y le da el **alta**, que libera su cama (regla 7).

Antes de `EN_CURSO`, cualquiera de los dos médicos puede rechazar la derivación, con la restricción de la regla 3 de la sección 6.

### Mapa de pantallas (clases 10 y 12)

Cada paso del flujo con la pantalla que lo resuelve. "Médico con centro" es un médico derivante o
receptor con centro asignado; la pertenencia (origen o destino) la decide la consulta, no la pantalla.
Una pantalla de otro rol responde 404, como una solicitud de otro centro.

| Paso | Pantalla | Dirección | Quién puede abrirla |
|---|---|---|---|
| — | Ingresar con Google | `/ingresar` | Cualquiera (pública) |
| — | Cuenta sin centro (regla 4) | `/sin-acceso` | Médico con sesión, sin centro asignado |
| 1. Crear la solicitud (HU01) | Formulario con el DNI | `/solicitudes/nueva` | Médico derivante |
| 2. Signos vitales y sugerencia de IA (HU02) | Formulario de triaje; si la IA no responde, el médico elige el nivel | `/solicitudes/:id/triaje` | Médico derivante del origen, con la solicitud `PENDIENTE` |
| 3. Ranking de centros (HU03) | Lista de centros con cama del tipo requerido, por puntaje | `/solicitudes/:id/destino` | Médico derivante del origen, con la solicitud `EVALUANDO` |
| 4. Elegir el destino (HU04) | La misma pantalla: elige una opción y confirma | `/solicitudes/:id/destino` | Ídem |
| 5a. Ver las entrantes (HU06) | Listado filtrado por entrantes | `/?rol=destino` | Médico con centro |
| 5b. Aprobar o rechazar (HU04) | Botones en la tarjeta "Qué sigue" de la ficha; rechazar pide confirmación | `/solicitudes/:id` | Receptor del destino; el derivante del origen puede rechazar antes de `APROBADA` |
| 6. Seguir el traslado (HU07) | Ficha: triaje, tripulación y bitácora | `/solicitudes/:id` | Médico con centro, si su centro es origen o destino |
| 6a. Marcar la salida (HU07) | Botón "Iniciar traslado" en "Qué sigue", con confirmación | `/solicitudes/:id` | Derivante del origen, con la solicitud `APROBADA` |
| 6b. Marcar la llegada (HU07) | Botón "Marcar llegada del paciente" en "Qué sigue", con confirmación | `/solicitudes/:id` | Receptor del destino, con la solicitud `EN_CURSO` |
| 7a. Pasar a otra unidad (regla 7) | Selector "Pasar a la unidad" y botón "Pasar a otra unidad" en "Qué sigue" | `/solicitudes/:id` | Receptor del destino, con el paciente internado (`FINALIZADA`, sin alta) |
| 7b. Dar el alta (regla 7) | Botón "Dar de alta" en "Qué sigue", con confirmación | `/solicitudes/:id` | Ídem |
| — | Recorrido del traslado: tarjeta "Recorrido" con la ruta prevista entre origen y destino en un mapa, la distancia y el tiempo estimado (ADR 0013) | `/solicitudes/:id` | Médico con centro, si su centro es origen o destino, una vez elegido el destino |
| — | Corregir las camas libres de su centro (HU05) | `/camas` | Médico receptor |
| — | Listado de solicitudes del centro, con filtro por estado | `/` | Médico con centro |
| — | Galería del sistema visual | `/sistema` | Médico con centro |

**Panel de administración.** El admin no participa del flujo clínico: al entrar a la app va a
`/admin`, y para un médico esas pantallas no existen (404). No muestra solicitudes ni datos de
pacientes (matriz de `docs/api.md`). Usa los mismos casos de uso que los endpoints del admin.

| Tarea | Pantalla | Dirección | Quién puede abrirla |
|---|---|---|---|
| Ver quién espera centro (regla 4), los totales y las camas libres de la red | Resumen | `/admin` | Admin |
| Ver los usuarios con su rol y centro | Listado de usuarios | `/admin/usuarios` | Admin |
| Asignar rol y centro (regla 4: nadie se asigna un rol a sí mismo) | Formulario con dos selectores | `/admin/usuarios/:id` | Admin |
| Ver los centros con sus camas libres | Listado de centros | `/admin/centros` | Admin |
| Dar de alta un centro con sus camas libres de cada tipo (regla 7) | Formulario | `/admin/centros/nuevo` | Admin |
| Editar un centro, corregir sus camas (HU05) o darlo de baja (regla 5) | Formularios y botón con confirmación | `/admin/centros/:id` | Admin |

Sin pantalla todavía: asignar tripulación y registrar en la bitácora los eventos que no son la
salida, la llegada, el pase de unidad ni el alta (por ejemplo, una complicación clínica).

## 6. Reglas de negocio

Las restricciones que **no** son obvias y que la IA no puede adivinar. Estas son las que hay que revisar a mano.

1. Una `SolicitudTraslado` no puede derivarse a un `CentroSalud` cuya `UnidadCuidados` requerida (según la urgencia: Crítico/Alto → UTI, Medio → UCO, Bajo → sala común) tenga 0 camas disponibles. Tampoco al mismo centro de origen.
2. La sugerencia del nivel de urgencia puede ser reemplazada por el médico, y el sistema debe dejar registro de ese cambio. Hoy se registra si el nivel lo puso la IA o el médico (`origenNivel`); la corrección posterior de un nivel ya sugerido queda pendiente (ADR 0002).
3. Una `SolicitudTraslado` "Aprobada" ya no puede cancelarla el centro emisor: solo el receptor, que es quien reservó la cama. Al rechazarla, la cama vuelve al centro.
4. Un usuario que se registra con Google entra como médico derivante **sin centro** y no puede operar hasta que un admin le asigne centro (y, si corresponde, rol). Nadie puede asignarse un rol a sí mismo, y un admin no puede quitarse su propio rol.
5. No se puede dar de baja un centro que tenga usuarios o derivaciones (el historial es inmutable).
6. Un paciente (por DNI) no puede tener más de una derivación **abierta** (`PENDIENTE`, `EVALUANDO`, `APROBADA` o `EN_CURSO`) desde el mismo centro de origen: dos derivaciones del mismo paciente reservarían dos camas para una persona. Cuando la derivación se rechaza o finaliza, el paciente se puede volver a derivar. Es una regla de "uno solo" (clase 14): la cumple la base con un índice único, no un `if` (ADR 0010). El alcance es el centro de origen a propósito: un 409 por una derivación de otro hospital revelaría que ese paciente está siendo derivado allá.
7. La cama sigue al paciente. Al dar de alta un centro, el admin carga las camas libres de cada tipo de unidad (una unidad por tipo). La cama se **reserva** al aprobar la derivación (HU04) y el paciente la **ocupa** cuando llega. Con el paciente internado (`FINALIZADA`, sin alta), el receptor del destino puede **pasarlo a otra unidad** de su centro: libera la cama que ocupa y toma una del tipo nuevo, todo o nada; si no queda cama de ese tipo, no se mueve nada ("Capacidad agotada"). El **alta** libera su cama, una sola vez. El receptor (su centro) y el admin (cualquiera) pueden corregir las camas a mano, por los pacientes que no llegan por CareRoute. El alta y el pase son reglas de "una sola vez": las cumple la base (ADR 0012).
7. Cada centro marca lo que ve (ADR 0011): la salida del paciente (`APROBADA` → `EN_CURSO`) la marca solo el médico derivante del centro de origen, y la llegada (`EN_CURSO` → `FINALIZADA`) solo el médico receptor del centro de destino. Ninguno de los dos da fe de algo que pasó en otro hospital. Desde `EN_CURSO` la derivación ya no se puede rechazar: el paciente está en la ambulancia.

## 7. Requisitos no funcionales

No son funcionalidades: son condiciones que todo el sistema tiene que cumplir. Se escriben ahora
porque al final del cuatrimestre ya no se pueden arreglar. En la **clase 10** se auditan contra lo
que hayan construido.

### Usabilidad

Los cinco criterios del material de la clase 2, convertidos en algo **medible**. Reemplacen los
ejemplos por los de su dominio: lo que importa es que se pueda verificar, no que suene bien.

- **Eficiencia:** Iniciar una solicitud de derivación tiene que poder hacerse en menos de 4 interacciones (clics).
- **Errores:** Si falta un campo obligatorio en el triaje, se señala visualmente el campo faltante y no se pierde lo ya cargado.
- **Aprendizaje:** Un médico que nunca usó el sistema puede completar el formulario de derivación sin que le expliquen.
- **Recuerdo:** El botón para ver las derivaciones entrantes está a un clic desde la home y siempre en la misma posición de la cabecera.
- **Satisfacción:** Se probará el flujo completo con un profesional de la salud ajeno al equipo antes del Demo Day.

**Auditoría (clases 10 y 12):**

| Criterio | Estado | Evidencia |
|---|---|---|
| Eficiencia | ✅ Cumple (clase 12) | Desde cualquier pantalla: "Nueva solicitud" en la barra (1), DNI, "Crear solicitud" (2). Dos interacciones |
| Errores | ✅ Cumple (clase 12) | El campo con error se marca (`aria-invalid` y borde) y el mensaje se escribe debajo; el formulario conserva lo cargado (`components/campo.tsx`, `lib/formularios.ts`) |
| Aprendizaje | ⏳ Pendiente | Se prueba con alguien ajeno cuando el formulario exista |
| Recuerdo | ✅ Cumple | "Entrantes" está en la barra (`components/navegacion.tsx`), a un clic desde cualquier pantalla con sesión, siempre en el mismo lugar |
| Satisfacción | ⏳ Pendiente | Prueba con un profesional de la salud antes del Demo Day |

### Accesibilidad

Esta lista es **igual para todos los proyectos**: no hay que adaptarla, hay que cumplirla.

- [x] Todo se puede operar **con el teclado**, y se ve dónde está el foco. Todos los controles son
  nativos (`<a>`, `<button>`, `<select>`); el foco es un anillo sólido de 2 px (`components/ui/`) o
  un contorno del color `--ring` (`app/globals.css`). Recorrido con Tab verificado en `/sistema`.
- [x] Los campos de formulario tienen `label` asociado, no solo *placeholder* (`htmlFor` + `useId`
  en `components/campo.tsx`; los grupos de opciones, con `fieldset` y `legend`; el filtro del
  listado es un grupo de botones con `aria-pressed`, nombrado con `aria-labelledby`). Las
  pruebas e2e buscan cada campo por su etiqueta: si se pierde la asociación, fallan.
- [x] Las imágenes que informan tienen texto alternativo; las decorativas, alternativo vacío. No hay
  imágenes; el esqueleto de carga es `aria-hidden` y la pantalla anuncia "Cargando…" con `role="status"`.
- [x] El **contraste** entre texto y fondo llega a **4,5:1** (3:1 si la letra es grande). Ver la tabla.
- [x] El error nunca se comunica **solo con color**: siempre hay texto. Las alertas tienen título y
  descripción, los campos con error un mensaje debajo, y cada badge dice su estado.

**Contraste de los tokens** (`app/globals.css`, calculado con la fórmula de WCAG 2.1 por
`npm run contraste`, que falla si algún par no llega a su mínimo). Si se cambia un color, se
corre de nuevo y se reemplaza esta tabla.

| Par (texto / fondo) | Uso | Claro | Oscuro |
|---|---|---|---|
| `foreground` / `background` | texto (mín. 4,5) | 16,3:1 | 15,9:1 |
| `foreground` / `card` | texto en tarjeta (mín. 4,5) | 18,2:1 | 14,0:1 |
| `muted-foreground` / `background` | texto secundario (mín. 4,5) | 6,3:1 | 8,7:1 |
| `muted-foreground` / `card` | texto secundario en tarjeta (mín. 4,5) | 7,1:1 | 7,7:1 |
| `muted-foreground` / `muted` | texto secundario (hover) (mín. 4,5) | 6,0:1 | 6,8:1 |
| `primary-foreground` / `primary` | botón principal (mín. 4,5) | 6,4:1 | 8,4:1 |
| `primary` / `background` | enlace (mín. 4,5) | 5,8:1 | 8,4:1 |
| `primary` / `card` | enlace en tarjeta (mín. 4,5) | 6,4:1 | 7,4:1 |
| `primary` / `accent` | badge suave / opción elegida (mín. 4,5) | 5,6:1 | 5,7:1 |
| `accent-foreground` / `accent` | hover (mín. 4,5) | 15,7:1 | 10,8:1 |
| `secondary-foreground` / `secondary` | botón secundario (mín. 4,5) | 15,2:1 | 12,4:1 |
| `destructive` / `card` | texto de error (mín. 4,5) | 6,6:1 | 6,6:1 |
| `destructive` / `destructive-suave` | badge de rechazo (mín. 4,5) | 5,8:1 | 6,6:1 |
| `destructive-foreground` / `destructive` | botón destructivo (mín. 4,5) | 6,6:1 | 7,6:1 |
| `triaje-rojo-texto` / `triaje-rojo-suave` | badge nivel crítico (mín. 4,5) | 7,8:1 | 9,7:1 |
| `triaje-naranja-texto` / `triaje-naranja-suave` | badge nivel alto (mín. 4,5) | 7,4:1 | 10,0:1 |
| `triaje-amarillo-texto` / `triaje-amarillo-suave` | badge nivel medio (mín. 4,5) | 7,5:1 | 10,3:1 |
| `triaje-verde-texto` / `triaje-verde-suave` | badge nivel bajo (mín. 4,5) | 7,2:1 | 9,5:1 |
| `ring` / `background` | foco (mín. 3) | 5,8:1 | 8,4:1 |
| `ring` / `card` | foco en tarjeta (mín. 3) | 6,4:1 | 7,4:1 |
| `input` / `card` | borde de campo (mín. 3) | 4,3:1 | 5,0:1 |
| `triaje-rojo` / `card` | franja de nivel crítico (mín. 3) | 5,7:1 | 5,1:1 |
| `triaje-naranja` / `card` | franja de nivel alto (mín. 3) | 4,1:1 | 7,2:1 |
| `triaje-verde` / `card` | franja de nivel bajo (mín. 3) | 4,3:1 | 7,1:1 |
| `marca-texto` / `marca-fondo` | panel de la marca (login) (mín. 4,5) | 15,9:1 | 15,9:1 |
| `marca-principal` / `marca-fondo` | logo y destacado sobre el panel de la marca (mín. 4,5) | 8,4:1 | 8,4:1 |

La franja amarilla del nivel medio no llega a 3:1 sobre blanco (es el amarillo del triaje) y
no está en la tabla a propósito: es decorativa. El nivel siempre está escrito en el badge de
al lado, con texto que sí llega a 7,5:1.

## 8. Integración externa

### 8.1 OpenAI — sugerencia de urgencia (implementada, clase 7)

**Cuál:** OpenAI API, `POST /v1/chat/completions`, modelo `gpt-4o-mini` con Structured Outputs. Ver [ADR 0003](./adr/0003-api-externa-triaje.md).
**Para qué:** Sugerir el nivel de urgencia (BAJO, MEDIO, ALTO, CRÍTICO) a partir de los signos vitales de la `EvaluacionTriaje` (HU02). Solo viajan los tres signos vitales: nunca el DNI ni otro dato que identifique al paciente.
**Dónde vive:** `lib/servicios/openai.ts`, único archivo que conoce la URL y la credencial (`OPENAI_API_KEY`, solo servidor). Timeout de 8 s, para cumplir los 10 s de RNF01 con margen.

**Qué pasa si falla** (clave inválida, cuota agotada, OpenAI caído o más de 8 s sin responder):

| Operación afectada | Esencial o accesoria | Qué hace el sistema | Qué ve el usuario |
|---|---|---|---|
| `POST /api/solicitudes/:id/evaluacion` **sin** nivel manual | **Esencial**: sin nivel no hay evaluación que guardar | Llama a OpenAI **antes** de guardar. Si falla, responde `502` y no guarda nada: la solicitud sigue `PENDIENTE`, sin evaluación. Loguea el error del proveedor con el id de la solicitud | "No pudimos obtener la sugerencia de urgencia: el servicio de IA no respondió. Elegí el nivel manualmente y volvé a enviar la evaluación." + la lista de niveles para elegir |
| `POST /api/solicitudes/:id/evaluacion` **con** nivel manual | No usa el servicio | Guarda con el nivel que eligió el médico (caso de error de HU02) | La evaluación registrada, con `origenNivel: "MANUAL"` |
| Resto de la API (ranking, aprobación, rechazo, disponibilidad) | No usan el servicio | Funcionan igual | Nada distinto |

### 8.2 Evolution API (WhatsApp) — notificaciones (pendiente)

**Cuál:** Evolution API. Ver [ADR 0004](./adr/0004-notificaciones-whatsapp.md).
**Para qué:** Avisar al centro de destino cuando el derivante lo elige (HU06).
**Qué pasa si se cae:** Es **accesoria**: se llama **después** de asignar el destino, la asignación queda hecha igual y la respuesta es `200`. El receptor se entera por el listado (`GET /api/solicitudes?rol=destino&estado=EVALUANDO`).
**Estado:** no implementada. Necesita la migración que agrega `telefonoNotificacion` a `CentroSalud` (ADR 0004).

### 8.3 OSRM y OpenStreetMap — recorrido del traslado (implementado)

**Cuáles:** los mosaicos del mapa de **OpenStreetMap** (los pide el navegador, con Leaflet) y el
servidor de rutas **OSRM** (`GET /route/v1/driving/…`, lo llama el servidor). Sin claves. Ver
[ADR 0013](./adr/0013-mapa-del-traslado.md).
**Para qué:** mostrar en la ficha la ruta prevista entre el centro de origen y el de destino, con
la distancia por calles y el tiempo estimado. A OSRM solo viajan las coordenadas de los dos
centros: nunca datos del paciente.
**Dónde vive:** `lib/servicios/rutas.ts` (`RUTAS_BASE_URL`, solo servidor), con timeout de 5 s. La
ruta entre dos centros se guarda un día en la caché de Next.
**No es:** la posición en vivo de la ambulancia. Para eso haría falta que la tripulación mande su
GPS, y antes poder asignar la tripulación (pendiente, ADR 0002).

**Qué pasa si falla** (OSRM caído, más de 5 s, sin ruta, o un centro sin coordenadas):

| Situación | Esencial o accesoria | Qué hace el sistema | Qué ve el usuario |
|---|---|---|---|
| OSRM no responde | **Accesoria** | Calcula la distancia en línea recta entre los centros (`lib/distancia.ts`) y la ficha carga igual: la tarjeta va en su propio `<Suspense>` | "1,6 km en línea recta · no se pudo calcular la ruta por calles" y la línea recta punteada en el mapa |
| Un centro sin coordenadas | — | No llama a OSRM | "Falta la ubicación de [centro]. El administrador la carga en Centros" |
| Los mosaicos de OpenStreetMap no cargan | Accesoria | Nada: es el navegador | El mapa en gris; la distancia y los nombres siguen escritos al lado |

## 9. Fuera de alcance

Lo que decidimos **no** hacer, para no volver a discutirlo en la clase 12.

- Historias Clínicas Electrónicas (HCE) completas del paciente.
- Facturación y cobros a obras sociales.
- Desarrollo de aplicación móvil nativa (se hará diseño web responsive, pero no app para stores).
