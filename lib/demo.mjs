// La démo filmée d'un scénario, pour les tests E2E Playwright du projet.
// La vidéo s'ouvre sur le scénario tel que la spec l'écrit (Étant donné, Quand, Alors),
// montre chaque étape avec son titre le temps de la lire, encadre ce que l'étape vérifie,
// et se termine sur l'état final et le verdict.
// Le projet importe `test` et `expect` d'ici au lieu de @playwright/test, et règle la vidéo avec VIDEO.
import { test as base, expect } from '@playwright/test';
import { DUREES, VIDEO, carton, encadre, scenariosDeLaSpec, verdict } from './narration.mjs';

export { DUREES, VIDEO, expect };

const ID = /\[([a-z0-9][a-z0-9/-]*\/[a-z0-9-]+)\]/;

// Les encadrés de l'étape en cours : ils restent jusqu'à l'étape suivante, ou jusqu'au verdict pour la dernière.
const encadres = [];
async function retirerEncadres() {
  for (const d of encadres.splice(0)) await d?.dispose?.();
}

export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    const id = ID.exec(testInfo.title)?.[1];
    const scenario = id ? scenariosDeLaSpec().get(id) : null;
    if (scenario) {
      await page.setContent(carton(scenario));
      await page.waitForTimeout(DUREES.carton);
    }
    await use(page);
    if (!page.isClosed()) {
      await page.screencast?.showOverlay?.(verdict(testInfo.status === testInfo.expectedStatus), { duration: DUREES.fin });
      await page.waitForTimeout(DUREES.fin);
    }
    await retirerEncadres();
  },
});

/**
 * Une étape du scénario, filmée : son titre (« Quand j'ouvre le rapport ») s'affiche en bas de la vidéo,
 * et l'état reste à l'écran le temps de le lire.
 */
export async function etape(page, titre, fn) {
  return test.step(titre, async () => {
    await retirerEncadres();
    const r = await fn();
    await page.waitForTimeout(DUREES.etape);
    return r;
  });
}

/** Encadre les éléments que le scénario vérifie : on voit dans la vidéo ce que l'étape prouve. */
export async function montrer(page, ...locators) {
  const boites = [];
  for (const l of locators) for (const el of await l.all()) boites.push(await el.boundingBox());
  const html = boites.filter(Boolean).map(encadre).join('');
  if (html) encadres.push(await page.screencast?.showOverlay?.(html));
}
