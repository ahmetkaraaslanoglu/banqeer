import { z } from "zod";

import { invokeCommand } from "../client";
import {
  RequestExampleListSchema,
  RequestExampleSchema,
  type ExampleInput,
  type RequestExample,
} from "../schemas/example";

/** `example_list`: the examples of a saved request. */
export function listExamples(requestId: string): Promise<RequestExample[]> {
  return invokeCommand("example_list", { requestId }, RequestExampleListSchema);
}

/** `example_create`: keep a response as an example. */
export function createExample(input: ExampleInput): Promise<RequestExample> {
  return invokeCommand("example_create", { input }, RequestExampleSchema);
}

/** `example_rename`: rename an example. */
export function renameExample(id: string, name: string): Promise<RequestExample> {
  return invokeCommand("example_rename", { id, name }, RequestExampleSchema);
}

/** `example_delete`: delete an example. */
export async function deleteExample(id: string): Promise<void> {
  await invokeCommand("example_delete", { id }, z.null());
}
