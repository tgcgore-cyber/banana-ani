/// <reference types="vite/client" />
import type { AppApi } from '@shared/types';

export {};

interface HCaptchaApi {
  render(container: HTMLElement | string, options: Record<string, unknown>): string;
  reset(widgetId?: string): void;
  remove?(widgetId: string): void;
}

declare global {
  interface Window {
    bananaAni: AppApi;
    hcaptcha?: HCaptchaApi;
  }
}
