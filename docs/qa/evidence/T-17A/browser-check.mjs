// Local visual/component and PWA regression harness. This is NOT a reservation-flow test.
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const out = 'docs/qa/evidence/T-17A';
mkdirSync(out, { recursive: true });
const before = process.argv.includes('--before');
const previous = (path) => execFileSync('git', ['show', `2943a76:${path}`], { encoding: 'utf8' });
let oldWorker = true;
const fixture = `<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prueba aislada de fundamentos A</title><link rel="stylesheet" href="/globals.css"></head><body>
<a class="skip-link" href="#main">Saltar al contenido</a>
<header class="site-header"><a href="#main" class="brand">ReservaFácil</a><nav aria-label="Cuenta"><a href="#panel">Panel del salón</a><a href="#cuenta">Mis reservas</a><form><button type="button" class="secondary">Cerrar sesión</button></form></nav><nav class="locales" aria-label="Idioma"><a href="#de" lang="de">Deutsch</a><a href="#en" lang="en">English</a><a href="#es" lang="es">Español</a></nav></header>
<main id="main"><h1>Fundamentos de Agenda de citas</h1><p>Fixture de componentes: no representa una reserva funcional.</p>
<nav class="subnav" aria-label="Panel"><a href="#equipo">Equipo</a><a href="#calendario">Calendario</a><a href="#servicios">Servicios</a></nav>
<form><fieldset><legend>Datos de prueba</legend><label>Nombre<input autocomplete="name" name="name"></label><label>Servicio<select><option>Corte y peinado</option></select></label><label>Notas<textarea rows="2"></textarea></label><label class="check"><input type="checkbox">Acepto recibir avisos</label></fieldset><div class="actions"><button type="button">Guardar</button><button type="button" class="secondary">Volver</button><button type="button" class="danger">Eliminar</button><button type="button" disabled>Enviando</button></div></form>
<p class="notice" role="status">Información de la cita.</p><p class="notice ok" role="status">Cambios guardados.</p><p class="notice error" role="alert">Revisa los datos.</p><p class="notice warn" role="note">La cita comienza en menos de 12 horas.</p>
<ul class="plain"><li><span>Corte · 30 min · 35 CHF</span><a class="button secondary" href="#reservar">Reservar</a></li></ul>
<nav class="tabs" aria-label="Vistas"><a href="#dia" aria-current="page">Día</a><a href="#semana">Semana</a></nav><nav class="pager" aria-label="Fechas"><a href="#anterior">Anterior</a><a href="#hoy">Hoy</a><a href="#siguiente">Siguiente</a></nav>
<table class="calendar"><caption>Noviembre de 2026</caption><thead><tr>${['lu','ma','mi','ju','vi','sa','do'].map(x=>`<th scope="col">${x}</th>`).join('')}</tr></thead><tbody><tr>${[16,17,18,19,20,21,22].map(x=>`<td><a href="#dia-${x}" ${x===21?'aria-current="true"':''}>${x}</a></td>`).join('')}</tr></tbody></table>
<ul class="plain slots"><li><a href="#hora1" aria-current="true">10:00</a></li><li><a href="#hora2">10:30</a></li></ul>
<form class="toolbar"><label>Empleado<select><option>Todos los empleados</option></select></label><label>Fecha<input type="date" value="2026-11-21"></label><button type="button" class="secondary">Mostrar</button></form>
<dl><dt>Nombre del salón</dt><dd>Salón de prueba con nombre largo</dd><dt>Dirección</dt><dd>Basilea</dd></dl></main></body></html>`;
const server = createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
  res.setHeader('Cache-Control', 'no-store');
  if (path === '/sw.js') { res.setHeader('Content-Type', 'application/javascript'); return res.end(oldWorker ? previous('public/sw.js') : readFileSync('public/sw.js')); }
  if (path === '/offline.html') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(oldWorker ? previous('public/offline.html') : readFileSync('public/offline.html')); }
  if (path === '/globals.css') { res.setHeader('Content-Type', 'text/css'); return res.end(before ? previous('src/app/globals.css') : readFileSync('src/app/globals.css')); }
  if (/^\/styles\/(panel|public|auth)\.css$/.test(path)) { res.setHeader('Content-Type', 'text/css'); return res.end(readFileSync(`src${path}`)); }
  res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(fixture);
});
await new Promise(resolve => server.listen(3172, '127.0.0.1', resolve));
const browser = await chromium.launch({ headless: true });
const results = [];
try {
  for (const colorScheme of ['light', 'dark']) for (const width of [375, 1280]) {
    const context = await browser.newContext({ colorScheme, viewport: { width, height: 900 } });
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:3172/');
    await page.screenshot({ path: `${out}/${before?'before':'after'}-components-${colorScheme}-${width}.png`, fullPage: true });
    if (!before) {
      assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, 'fixture overflow');
      const heights = await page.locator('button, .button, input:not([type=checkbox]), select, textarea, label.check, nav a, .site-header .brand, table.calendar td a, ul.slots a').evaluateAll(nodes=>nodes.map(n=>({tag:n.tagName, text:n.textContent?.trim().slice(0,40), height:n.getBoundingClientRect().height})));
      assert.ok(heights.every(x=>x.height>=44), JSON.stringify(heights.filter(x=>x.height<44)));
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
      assert.deepEqual(axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})), []);
      // Natural Tab sequence, no locator.focus(): first skip link, then every enabled control/link.
      await page.goto('about:blank');
      await page.goto('http://127.0.0.1:3172/');
      const expected = await page.locator('a[href], button:not(:disabled), input, select, textarea').evaluateAll(nodes=>nodes.map((n,i)=>{n.dataset.tabIndex=String(i);return i;}));
      const visited=[];
      for (let step=0; step<expected.length*5 && visited.length<expected.length; step++) {
        await page.keyboard.press('Tab');
        const focus = await page.evaluate(()=>({id:Number(globalThis.document.activeElement.dataset.tabIndex), tag:globalThis.document.activeElement.tagName, type:globalThis.document.activeElement.getAttribute('type'), visible:globalThis.document.activeElement.matches(':focus-visible'), width:globalThis.getComputedStyle(globalThis.document.activeElement).outlineWidth, style:globalThis.getComputedStyle(globalThis.document.activeElement).outlineStyle, offset:globalThis.getComputedStyle(globalThis.document.activeElement).outlineOffset}));
        assert.equal(focus.width,'3px'); assert.equal(focus.style,'solid',JSON.stringify(focus)); assert.equal(focus.offset,'2px');
        if (visited.at(-1)!==focus.id) visited.push(focus.id);
      }
      assert.deepEqual(visited,expected);
      results.push({kind:'components',colorScheme,width,axe:0,minHeight:Math.min(...heights.map(x=>x.height)),naturalTabStops:expected.length});
    }
    await context.close();
  }
  if (!before) {
    const context = await browser.newContext({ forcedColors: 'active', reducedMotion: 'reduce', viewport: { width:375,height:900 } });
    const page = await context.newPage(); await page.goto('http://127.0.0.1:3172/'); await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>globalThis.getComputedStyle(globalThis.document.activeElement).outlineStyle),'solid');
    const borders = await page.locator('button, input:not([type=checkbox]), select, textarea').evaluateAll(nodes=>nodes.map(n=>({width:globalThis.getComputedStyle(n).borderTopWidth,style:globalThis.getComputedStyle(n).borderTopStyle,transition:globalThis.getComputedStyle(n).transitionDuration})));
    assert.ok(borders.every(x=>parseFloat(x.width)>=1 && x.style==='solid' && x.transition==='0s'));
    await page.screenshot({path:`${out}/forced-colors-375.png`,fullPage:true}); await context.close();
    results.push({kind:'forced-colors/reduced-motion',passed:true});

    // Same browser context and origin: install actual previous worker, then serve the new revision.
    const pwa = await browser.newContext(); const tab = await pwa.newPage(); await tab.goto('http://127.0.0.1:3172/es/prueba');
    await tab.evaluate(async()=>{await globalThis.navigator.serviceWorker.register('/sw.js'); await globalThis.navigator.serviceWorker.ready;});
    await tab.waitForFunction(()=>globalThis.navigator.serviceWorker.controller!==null);
    assert.deepEqual(await tab.evaluate(()=>globalThis.caches.keys()),['reservafacil-offline-v2']);
    await pwa.setOffline(true); await tab.reload();
    assert.equal(await tab.evaluate(()=>globalThis.getComputedStyle(globalThis.document.body).backgroundColor),'rgb(255, 255, 255)');
    await pwa.setOffline(false); oldWorker=false;
    await tab.evaluate(async()=>{const reg=await globalThis.navigator.serviceWorker.getRegistration(); await reg.update();});
    await tab.waitForFunction(async()=>{const keys=await globalThis.caches.keys();return keys.includes('reservafacil-offline-v3')&&!keys.includes('reservafacil-offline-v2');});
    await pwa.setOffline(true); await tab.reload();
    assert.equal(await tab.evaluate(()=>globalThis.getComputedStyle(globalThis.document.body).backgroundColor),'rgb(244, 246, 245)');
    assert.equal(await tab.locator('section:visible h1').textContent(),'Sin conexión a internet');
    const entries=await tab.evaluate(async()=>{const c=await globalThis.caches.open('reservafacil-offline-v3');return (await c.keys()).map(r=>new URL(r.url).pathname);});
    assert.deepEqual(entries,['/offline.html']);
    await tab.setViewportSize({width:375,height:812}); await tab.screenshot({path:`${out}/upgraded-offline-light-375.png`,fullPage:true});
    await tab.emulateMedia({colorScheme:'dark'}); assert.equal(await tab.evaluate(()=>globalThis.getComputedStyle(globalThis.document.body).backgroundColor),'rgb(16, 20, 21)');
    await tab.screenshot({path:`${out}/upgraded-offline-dark-375.png`,fullPage:true});
    await pwa.setOffline(false); await tab.getByRole('button',{name:'Intentar de nuevo'}).click(); await tab.getByRole('heading',{name:'Fundamentos de Agenda de citas'}).waitFor();
    await pwa.close(); results.push({kind:'PWA upgrade v2→v3',oldOffline:true,newOffline:true,oldCacheRemoved:true,cacheEntries:entries,retryOnline:true});

    // Actual Next production pages, no backend fixtures and no form submission.
    for (const colorScheme of ['light','dark']) for (const width of [375,1280]) {
      const context=await browser.newContext({colorScheme,viewport:{width,height:900}}); const page=await context.newPage();
      for (const locale of ['de','en','es']) for (const route of ['','/login','/signup','/forgot-password']) {
        const path=`/${locale}${route}`; const response=await page.goto(`http://127.0.0.1:3171${path}`); assert.equal(response.status(),200,path);
        assert.equal(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),true,path);
        const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze(); assert.deepEqual(axe.violations.map(v=>v.id),[],path);
        if(locale==='es' && route==='/login') await page.screenshot({path:`${out}/actual-login-${colorScheme}-${width}.png`,fullPage:true});
        results.push({kind:'actual Next page',path,colorScheme,width,status:200,axe:0});
      }
      await page.goto('http://127.0.0.1:3171/es/login');
      const count=await page.locator('a[href], button:not(:disabled), input:not([type=hidden]), select, textarea').count();
      for(let i=0;i<count;i++) {await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>globalThis.getComputedStyle(globalThis.document.activeElement).outlineWidth),'3px');}
      await context.close();
    }
  }
  writeFileSync(`${out}/${before?'before':'browser-results'}.json`,JSON.stringify(results,null,2));
  console.log(JSON.stringify({passed:true,checks:results.length,mode:before?'baseline fixtures':'components, PWA upgrade and real public/auth pages'}));
} finally { await browser.close(); await new Promise(resolve=>server.close(resolve)); }
