// Her derlemede değişen sürüm kimliği (sayfa ve version.json aynı değeri taşır)
export const BUILD_ID: string = (globalThis as any).__KS_BUILD ??= String(Date.now());
