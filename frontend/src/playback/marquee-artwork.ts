import { errorCode } from "../core/api";

type ReadImage = (signal: AbortSignal) => Promise<Blob | null>;

/** Own one visible image. A new title or permission scope retires its requests and URL. */
export class MarqueeArtwork {
  url = "";
  private key = "";
  private controller?: AbortController;

  clear() {
    this.controller?.abort();
    this.controller = undefined;
    this.key = "";
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = "";
  }

  async update(
    key: string,
    reads: ReadImage[],
    changed: () => void,
    denied: () => void,
  ) {
    if (key === this.key) return;
    this.clear();
    this.key = key;
    for (const read of reads) {
      const controller = (this.controller = new AbortController());
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const blob = await read(controller.signal);
        if (this.controller !== controller) return;
        if (blob && !controller.signal.aborted) {
          this.url = URL.createObjectURL(blob);
          changed();
          return;
        }
      } catch (error) {
        if (this.controller !== controller) return;
        if (errorCode(error) === "unauthorized") {
          denied();
          return;
        }
      } finally {
        clearTimeout(timeout);
        if (this.controller === controller) this.controller = undefined;
      }
    }
  }

  failed() {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = "";
  }
}
