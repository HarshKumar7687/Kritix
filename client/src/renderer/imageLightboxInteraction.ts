interface BackdropClickEvent {
  target: EventTarget | null;
  currentTarget: EventTarget;
  stopPropagation: () => void;
}

export function openImageLightboxFromClick(event: Pick<BackdropClickEvent, "stopPropagation">, open: () => void, isolateInteractions = false): void {
  if (isolateInteractions) event.stopPropagation();
  open();
}

export function closeImageLightboxOnBackdropClick(event: BackdropClickEvent, close: () => void, isolateInteractions = false): void {
  if (isolateInteractions) event.stopPropagation();
  if (event.target === event.currentTarget) close();
}
