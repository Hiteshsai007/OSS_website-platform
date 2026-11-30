const DEFAULT_RETURN_PATH = "/dashboard";

export function getSafeReturnPath(value: string | null, origin: string): string {
  if (!value) {
    return DEFAULT_RETURN_PATH;
  }

  try {
    const destination = new URL(value, origin);
    if (destination.origin !== origin || !destination.pathname.startsWith("/")) {
      return DEFAULT_RETURN_PATH;
    }

    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return DEFAULT_RETURN_PATH;
  }
}
