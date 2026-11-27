import { json, error, leerJSON, obtener, guardar } from './lib/comun.mjs';
import { elPaisNumero } from './lib/fuentes.mjs';
import { resultadosActuales } from './lib/sorteo.mjs';
import { SORTEO, normalizar } from '../../public/js/motor.js';

const INICIO = Date.parse(SORTEO.inicioISO);

export default async (req) => {
  const url = new URL(req.url);

  // Importes según la fuente para números concretos (pedrea cuando solo hay resumen)
  if (url.pathname.endsWith('/numeros') && req.method === 'POST') {
    const { numeros = [] } = await leerJSON(req);
    const lista = [...new Set(numeros.map(normalizar).filter(Boolean))].slice(0, 60);
    const ajustes = await obtener('config/ajustes', { modo: 'auto' });
    if (ajustes.modo !== 'auto' || Date.now() < INICIO) return json({ importes: {} });
    const cache = await obtener('cache/importes');
    const importes = {};
    if (cache && Date.now() - cache.at < 120000) {
      lista.forEach((n) => { importes[n] = cache.importes[n] || 0; });
      return json({ importes, fuente: 'lista' });
    }
    await Promise.all(lista.map(async (n) => {
      const c = await obtener(`cache/elpais/${n}`);
      if (c && Date.now() - c.at < 60000) { importes[n] = c.billete; return; }
      try { const b = await elPaisNumero(n); importes[n] = b; await guardar(`cache/elpais/${n}`, { at: Date.now(), billete: b }); } catch { /* sin dato */ }
    }));
    return json({ importes, fuente: 'elpais' });
  }

  if (req.method !== 'GET') return error('Método no permitido.', 405);

  return json(await resultadosActuales());
};

export const config = { path: ['/api/resultados', '/api/resultados/numeros'] };
