import { invokeCommand } from "../client";
import {
  OpenApiExportSchema,
  OpenApiImportSchema,
  type OpenApiExport,
  type OpenApiImport,
} from "../schemas/openapi";

/** `openapi_import`: read an OpenAPI 3 file into a collection and an environment. */
export function importOpenApi(filePath: string): Promise<OpenApiImport> {
  return invokeCommand("openapi_import", { filePath }, OpenApiImportSchema);
}

/** `openapi_export`: write a collection as OpenAPI 3.0.3 (`.json` → JSON, else YAML). */
export function exportOpenApi(collectionId: string, filePath: string): Promise<OpenApiExport> {
  return invokeCommand("openapi_export", { collectionId, filePath }, OpenApiExportSchema);
}
