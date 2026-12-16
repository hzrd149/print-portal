type NappletWindow = Window & {
  napplet?: Record<string, unknown>;
};

/** Return whether the runtime injected a domain for this load. */
export function hasDomain(napplet: Record<string, unknown> | undefined, domain: string): boolean {
  return Boolean(napplet?.[domain]);
}

/** Check a domain on the runtime-owned global without exposing it for calls. */
export function runtimeHasDomain(domain: string): boolean {
  return hasDomain((window as NappletWindow).napplet, domain);
}

/** Return whether an injected domain offers `method`, a capability newer than the domain itself. */
export function hasMethod(napplet: Record<string, unknown> | undefined, domain: string, method: string): boolean {
  const value = napplet?.[domain];
  return Boolean(value) && typeof (value as Record<string, unknown>)[method] === 'function';
}

/** Check a domain method on the runtime-owned global without exposing it for calls. */
export function runtimeHasMethod(domain: string, method: string): boolean {
  return hasMethod((window as NappletWindow).napplet, domain, method);
}
