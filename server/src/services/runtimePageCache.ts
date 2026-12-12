interface HeaderResponse {
  setHeader(name: string, value: string): unknown;
}

export function setRuntimePageCachePolicy(response: HeaderResponse): void {
  response.setHeader("Cache-Control", "no-store");
}
