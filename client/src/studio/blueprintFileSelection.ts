export function takeBlueprintFileSelection(input: Pick<HTMLInputElement, "files" | "value">): File | undefined {
  const file = input.files?.[0];
  input.value = "";
  return file;
}
