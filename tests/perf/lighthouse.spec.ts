import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, expect, test } from '@playwright/test';
import { launch } from 'chrome-launcher';
import lighthouse from 'lighthouse';
import {
  addEmployee,
  addSchedule,
  addService,
  assignService,
  cleanup,
  createCompany,
  createUser,
  uniqueEmail,
} from '../e2e/helpers/backend';

// NFR-003: en la página pública, con Lighthouse móvil por defecto sobre la build de producción: 95 o más en Performance, Accessibility,
// Best Practices y SEO, y LCP inferior a 2,5 s. Se mide cada página RUNS veces y se exige la mediana (la peor ejecución también se anota).

test.afterAll(cleanup);

const RUNS = 5;
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'] as const;
type Category = (typeof CATEGORIES)[number];

interface Run {
  scores: Record<Category, number>;
  lcpMs: number;
  tbtMs: number;
  cls: number;
}

const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

async function measure(url: string): Promise<Run> {
  const chrome = await launch({ chromePath: chromium.executablePath(), chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu'] });
  try {
    const result = await lighthouse(url, { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: [...CATEGORIES] });
    const lhr = result?.lhr;
    if (!lhr) throw new Error('Lighthouse no devolvió resultado');
    const scores = Object.fromEntries(CATEGORIES.map((c) => [c, lhr.categories[c]?.score ?? 0])) as Record<Category, number>;
    return {
      scores,
      lcpMs: lhr.audits['largest-contentful-paint']?.numericValue ?? Number.POSITIVE_INFINITY,
      tbtMs: lhr.audits['total-blocking-time']?.numericValue ?? Number.POSITIVE_INFINITY,
      cls: lhr.audits['cumulative-layout-shift']?.numericValue ?? Number.POSITIVE_INFINITY,
    };
  } finally {
    chrome.kill();
  }
}

test('Lighthouse móvil: la página pública cumple NFR-003', async ({ baseURL }) => {
  const ownerId = await createUser(uniqueEmail('perf'));
  const company = await createCompany(ownerId);
  const serviceId = await addService(company.id, 'Corte', { duration: 30 });
  const employeeId = await addEmployee(company.id, 'Ana');
  await assignService(company.id, employeeId, serviceId);
  await addSchedule(company.id, employeeId, 1, 540, 720);

  const pages: Record<string, string> = {
    inicio: `${baseURL}/de`,
    perfil_del_salon: `${baseURL}/de/${company.slug}`,
    reservar: `${baseURL}/de/${company.slug}/book?service=${serviceId}`,
    entrar: `${baseURL}/de/login`,
  };

  const report: Record<string, { runs: Run[]; median: Record<string, number> }> = {};
  for (const [name, url] of Object.entries(pages)) {
    const runs: Run[] = [];
    for (let i = 0; i < RUNS; i += 1) runs.push(await measure(url));
    report[name] = {
      runs,
      median: {
        ...Object.fromEntries(CATEGORIES.map((c) => [c, median(runs.map((r) => r.scores[c]))])),
        lcpMs: median(runs.map((r) => r.lcpMs)),
        tbtMs: median(runs.map((r) => r.tbtMs)),
        cls: median(runs.map((r) => r.cls)),
      },
    };
  }

  mkdirSync('docs/qa/evidence', { recursive: true });
  writeFileSync('docs/qa/evidence/T-10-lighthouse.json', `${JSON.stringify({ date: new Date().toISOString(), lighthouse: '13.6.0', runsPerPage: RUNS, report }, null, 2)}\n`);

  for (const [name, entry] of Object.entries(report)) {
    for (const category of CATEGORIES) expect(entry.median[category], `${name}: ${category}`).toBeGreaterThanOrEqual(0.95);
    expect(entry.median.lcpMs, `${name}: LCP`).toBeLessThan(2500);
  }
});
