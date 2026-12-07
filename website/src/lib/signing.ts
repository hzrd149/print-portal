// Counts signer requests that wait for the user: the login proof (also when a
// print server asks to sign in again in the middle of a session) and the file
// host authorizations for large documents. A remote signer (NIP-46) may need
// the user to approve each one on another device, so screens that hide the
// rest of the app (the VR view) say so while one is pending.

let pending = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export const signing = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  /** Whether a signer request is waiting. */
  getSnapshot: () => pending > 0,
  /** Count `request` as pending until it settles. */
  track<T>(request: Promise<T>): Promise<T> {
    pending++;
    emit();
    const done = () => {
      pending--;
      emit();
    };
    request.then(done, done);
    return request;
  },
};
