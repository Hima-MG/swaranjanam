// Test stub. Tests that exercise real Server Actions put a session cookie in
// globalThis.__testCookies ({ name: value }); otherwise there are no cookies.
// Cookies an action sets are written back to globalThis.__testCookies.
export async function cookies() {
  return {
    get: (name) => (globalThis.__testCookies && name in globalThis.__testCookies ? { name, value: globalThis.__testCookies[name] } : undefined),
    set: (name, value) => {
      const cookie = typeof name === "object" ? name : { name, value };
      globalThis.__testCookies = { ...globalThis.__testCookies, [cookie.name]: cookie.value };
    },
  };
}
// Request headers a test wants the action to see: globalThis.__testHeaders ({ name: value }).
export async function headers() {
  return new Headers(globalThis.__testHeaders ?? {});
}
