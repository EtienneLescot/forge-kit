// Les types de la démo filmée (lib/demo.mjs), pour les projets en TypeScript strict.
// Le projet importe `test` et `expect` d'ici au lieu de @playwright/test, et règle la vidéo avec VIDEO.
import type {
  Locator,
  Page,
  PlaywrightTestArgs,
  PlaywrightTestOptions,
  PlaywrightWorkerArgs,
  PlaywrightWorkerOptions,
  TestType,
} from '@playwright/test';

export { expect } from '@playwright/test';

/** Le `test` de Playwright, qui filme le carton du scénario, puis l'état final et le verdict. */
export declare const test: TestType<PlaywrightTestArgs & PlaywrightTestOptions, PlaywrightWorkerArgs & PlaywrightWorkerOptions>;

/** Les durées, en millisecondes : le carton du scénario, chaque étape, et l'état final. */
export declare const DUREES: { readonly carton: number; readonly etape: number; readonly fin: number };

/** Le réglage de la vidéo, pour `use.video` de la configuration Playwright. */
export declare const VIDEO: PlaywrightWorkerOptions['video'];

/** Une étape du scénario, filmée : son titre s'affiche en bas de la vidéo, le temps de le lire. */
export declare function etape<T>(page: Page, titre: string, fn: () => T | Promise<T>): Promise<T>;

/** Encadre les éléments que l'étape vérifie. */
export declare function montrer(page: Page, ...locators: Locator[]): Promise<void>;
