export interface BackHandlerEntry {
  id: string;
  handler: () => void;
}

const backHandlerStack: BackHandlerEntry[] = [];

/**
 * Registers a LIFO back-navigation handler (used by modals/drawers on Android).
 * Re-registering the same id moves it to the top of the stack.
 */
export function pushBackHandler(id: string, handler: () => void): () => void {
  const idx = backHandlerStack.findIndex((entry) => entry.id === id);
  if (idx !== -1) {
    backHandlerStack.splice(idx, 1);
  }
  backHandlerStack.push({ id, handler });

  return () => {
    const removeIdx = backHandlerStack.findIndex((entry) => entry.id === id);
    if (removeIdx !== -1) {
      backHandlerStack.splice(removeIdx, 1);
    }
  };
}

/**
 * Invokes and consumes the topmost registered back handler, if any.
 * Returns true if a handler handled the back action.
 */
export function popAndRunBackHandler(): boolean {
  const top = backHandlerStack.pop();
  if (!top) return false;
  top.handler();
  return true;
}

export function clearAllBackHandlers(): void {
  backHandlerStack.length = 0;
}
