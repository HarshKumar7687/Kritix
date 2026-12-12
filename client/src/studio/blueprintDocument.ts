const maxBlueprintBytes = 12 * 1024 * 1024;
const maxBlueprintCharacters = 60_000;

function extensionOf(fileName: string): string {
  const separator = fileName.lastIndexOf(".");
  return separator < 0 ? "" : fileName.slice(separator + 1).toLowerCase();
}

function validateText(value: string): string {
  const normalized = value.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (normalized.includes("\u0000")) throw new Error("This blueprint looks like a binary file. Upload a text BBP, Word .docx, .txt, or .md file.");
  if (normalized.length < 40) throw new Error("The blueprint has too little readable text. Add the app requirements and try again.");
  if (normalized.length > maxBlueprintCharacters) throw new Error("This blueprint exceeds 60,000 characters. Split it into smaller blueprint files and upload one at a time.");
  return normalized;
}

function findEndOfCentralDirectory(view: DataView): number {
  const minimum = Math.max(0, view.byteLength - 65_557);
  for (let offset = view.byteLength - 22; offset >= minimum; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) return offset;
  }
  throw new Error("This Word file is not a readable .docx archive.");
}

async function unzipDocumentXml(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const directoryEnd = findEndOfCentralDirectory(view);
  const entryCount = view.getUint16(directoryEnd + 10, true);
  const directoryOffset = view.getUint32(directoryEnd + 16, true);
  let cursor = directoryOffset;

  for (let entry = 0; entry < entryCount; entry += 1) {
    if (cursor + 46 > view.byteLength || view.getUint32(cursor, true) !== 0x02014b50) break;
    const flags = view.getUint16(cursor + 8, true);
    const compression = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const fileNameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const nameStart = cursor + 46;
    const fileName = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + fileNameLength));
    cursor = nameStart + fileNameLength + extraLength + commentLength;
    if (fileName !== "word/document.xml") continue;
    if (flags & 1) throw new Error("Password-protected Word files cannot be read. Upload an unlocked .docx file.");
    if (uncompressedSize > 8 * 1024 * 1024 || compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) throw new Error("The Word document is too large to extract safely.");
    if (localHeaderOffset + 30 > view.byteLength || view.getUint32(localHeaderOffset, true) !== 0x04034b50) throw new Error("The Word document has an invalid content entry.");
    const localNameLength = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLength = view.getUint16(localHeaderOffset + 28, true);
    const dataOffset = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.slice(dataOffset, dataOffset + compressedSize);
    if (dataOffset + compressedSize > view.byteLength) throw new Error("The Word document content is incomplete.");
    if (compression === 0) return new TextDecoder("utf-8", { fatal: true }).decode(compressed);
    if (compression !== 8 || typeof DecompressionStream === "undefined") throw new Error("This browser cannot extract this Word file. Save the blueprint as .txt or .md instead.");
    const compressedBuffer = Uint8Array.from(compressed).buffer;
    const stream = new Blob([compressedBuffer]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const xmlBuffer = await new Response(stream).arrayBuffer();
    if (xmlBuffer.byteLength > 8 * 1024 * 1024) throw new Error("The Word document is too large to extract safely.");
    return new TextDecoder("utf-8", { fatal: true }).decode(xmlBuffer);
  }
  throw new Error("The Word file does not contain its main document text.");
}

function extractWordParagraphs(xmlText: string): string {
  const document = new DOMParser().parseFromString(xmlText, "application/xml");
  if (document.getElementsByTagName("parsererror").length > 0) throw new Error("The Word document text could not be decoded.");
  const paragraphs = Array.from(document.getElementsByTagNameNS("*", "p"));
  const paragraphText = paragraphs.map((paragraph) => {
    const collect = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? "";
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      const element = node as Element;
      if (element.localName === "tab") return "\t";
      if (element.localName === "br" || element.localName === "cr") return "\n";
      return Array.from(element.childNodes).map(collect).join("");
    };
    return Array.from(paragraph.childNodes).map(collect).join("");
  }).filter((text) => text.trim().length > 0);
  return paragraphText.join("\n");
}

export async function readBlueprintDocument(file: File): Promise<string> {
  if (file.size === 0) throw new Error("The selected blueprint file is empty.");
  if (file.size > maxBlueprintBytes) throw new Error("Blueprint files must be 12 MB or smaller.");
  const extension = extensionOf(file.name);
  if (["txt", "md", "bbp"].includes(extension)) return validateText(await file.text());
  if (extension === "docx") return validateText(extractWordParagraphs(await unzipDocumentXml(await file.arrayBuffer())));
  throw new Error("Upload a text BBP, Word .docx, .txt, or .md file. PDF extraction is not supported yet.");
}
