import { z } from "zod";

import { invokeCommand } from "../client";
import { PostmanImportSchema, type PostmanImport } from "../schemas/postman";

/** `postman_import`: read a Postman collection file into a new collection. */
export function importPostman(filePath: string): Promise<PostmanImport> {
  return invokeCommand("postman_import", { filePath }, PostmanImportSchema);
}

/** `postman_export`: write a collection as a Postman v2.1 file. */
export async function exportPostman(collectionId: string, filePath: string): Promise<void> {
  await invokeCommand("postman_export", { collectionId, filePath }, z.null());
}
