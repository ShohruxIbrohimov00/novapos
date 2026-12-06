// qz-tray (https://qz.io) — faqat NovaPOS ishlatadigan qismi
declare module 'qz-tray' {
  type Resolver = (value?: string) => void;
  const qz: {
    websocket: { isActive(): boolean; connect(o?: { retries?: number; delay?: number }): Promise<void> };
    security: {
      setCertificatePromise(h: (resolve: Resolver, reject: (e?: unknown) => void) => void): void;
      setSignaturePromise(f: (toSign: string) => (resolve: Resolver, reject: (e?: unknown) => void) => void): void;
    };
    printers: { getDefault(): Promise<string>; find(query?: string): Promise<string | string[]> };
    configs: { create(printer: string, options?: Record<string, unknown>): unknown };
    print(config: unknown, data: unknown[]): Promise<void>;
  };
  export default qz;
}
