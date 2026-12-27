/**
 * A small signal for the screens.
 *
 * When a sync writes new rows into the phone, this tells every screen to read
 * its data again at once. The signal is separate from the sync state, so a
 * screen can refresh in the middle of a sync, not only at its end.
 */
type Listener = () => void;

const listeners = new Set<Listener>();

export function onLiveChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function pingLiveChange(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // One screen with a problem must not stop the others.
    }
  }
}
