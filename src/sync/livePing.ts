/**
 * A small signal for the screens.
 *
 * When a sync writes new rows into the phone, this tells every screen to read
 * its data again. When the signal knows which orders changed, the screens read
 * only those orders, not the whole app.
 */
type Listener = (orderIds?: string[]) => void;

const listeners = new Set<Listener>();

export function onLiveChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Tells the screens that new rows are here.
 * Pass the changed order ids when you know them. Leave them out for a full
 * refresh.
 */
export function pingLiveChange(orderIds?: string[]): void {
  const ids = orderIds && orderIds.length ? [...new Set(orderIds)] : undefined;
  for (const listener of listeners) {
    try {
      listener(ids);
    } catch {
      // One screen with a problem must not stop the others.
    }
  }
}
