type SchemaObject = Record<string, unknown>;

function isSchemaObject(value: unknown): value is SchemaObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cloneSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneSchema);
  if (!isSchemaObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneSchema(item)]));
}

function containsReference(value: unknown, reference: string): boolean {
  if (Array.isArray(value)) return value.some((item) => containsReference(item, reference));
  if (!isSchemaObject(value)) return false;
  if (value.$ref === reference) return true;
  return Object.values(value).some((item) => containsReference(item, reference));
}

export function makeOllamaCompatibleSchema(schema: unknown): unknown {
  const compatibleSchema = cloneSchema(schema);
  if (!isSchemaObject(compatibleSchema)) return compatibleSchema;
  const definitions = compatibleSchema.$defs;
  if (!isSchemaObject(definitions)) return compatibleSchema;

  for (const [name, definition] of Object.entries(definitions)) {
    if (!isSchemaObject(definition) || !Array.isArray(definition.anyOf)) continue;
    const escapedName = name.replaceAll("~", "~0").replaceAll("/", "~1");
    if (containsReference(definition, `#/$defs/${escapedName}`)) {
      // Ollama's grammar parser cannot compile recursive anyOf unions.
      delete definition.anyOf;
    }
  }

  return compatibleSchema;
}
