/** Map only established browser destinations. A resolution is not access. */
export function managedBrowserDestination(destination: string): string | null {
  switch (destination) {
    case '/learn/enroll':
      return '/discover';
    case '/learn/activity':
    case '/learn/my-activity':
    case '/learn/my-courses':
    case '/learn/my-programs':
      return '/learning';
    default:
      return null;
  }
}

export function validManagedCode(code: string): boolean {
  return /^[A-Za-z0-9_-]{6,80}$/.test(code);
}
