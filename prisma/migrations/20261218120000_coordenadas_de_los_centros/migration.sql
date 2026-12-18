-- Coordenadas de cada centro de salud, para el mapa del traslado en la ficha
-- (ADR 0013). Opcionales: un centro sin coordenadas funciona igual; el admin las
-- carga en /admin/centros/:id.

-- AlterTable
ALTER TABLE "CentroSalud" ADD COLUMN     "latitud" DOUBLE PRECISION,
ADD COLUMN     "longitud" DOUBLE PRECISION;

-- Los centros del seed toman su ubicación. El HECA y el Centenario son las reales
-- (datos abiertos de la Municipalidad de Rosario, vía Wikidata); el Sanatorio de
-- prueba es ficticio: un punto en su dirección inventada (Córdoba 1000, centro de
-- Rosario). Si el centro no existe, no pasa nada.
UPDATE "CentroSalud" SET "latitud" = -32.952324, "longitud" = -60.669799
WHERE "id" = 'centro-origen-1' AND "latitud" IS NULL;
UPDATE "CentroSalud" SET "latitud" = -32.938148, "longitud" = -60.664913
WHERE "id" = 'centro-destino-1' AND "latitud" IS NULL;
UPDATE "CentroSalud" SET "latitud" = -32.946000, "longitud" = -60.638000
WHERE "id" = 'centro-sin-camas-1' AND "latitud" IS NULL;
