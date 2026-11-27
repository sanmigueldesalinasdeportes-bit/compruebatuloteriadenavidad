import { obtener, guardar } from './comun.mjs';
import { mejorFuente } from './fuentes.mjs';
import { estadoSimulacion } from './simulacion.mjs';
import { SORTEO, sanear, resultadosVacios, premiosCantados, TOTAL_PEDREA } from '../../../public/js/motor.js';

const INICIO = Date.parse(SORTEO.inicioISO);
const ETIQUETAS = { primero: 'primero', segundo: 'segundo', tercero: 'tercero' };

function estadoDerivado(r, estadoFuente) {
  if (estadoFuente === 'oficial') return 'oficial';
  const completos = premiosCantados(r) === 13 && r.pedrea.length >= TOTAL_PEDREA;
  if (completos) return 'provisional';
  return premiosCantados(r) || r.pedrea.length ? 'en-directo' : (Date.now() >= INICIO ? 'en-directo' : 'pendiente');
}

// Registra la hora a la que aparece cada premio mayor (para el "minuto a minuto")
async function actualizarHistorial(r) {
  const h = await obtener('cache/historial', []);
  const ya = new Set(h.map((x) => `${x.tipo}:${x.numero}`));
  const hora = new Date().toISOString();
  const nuevos = [];
  const mirar = (tipo, numero) => { if (numero && !ya.has(`${tipo}:${numero}`)) nuevos.push({ tipo, numero, hora }); };
  Object.keys(ETIQUETAS).forEach((t) => mirar(t, r[t]));
  r.cuartos.forEach((n) => mirar('cuarto', n));
  r.quintos.forEach((n) => mirar('quinto', n));
  if (nuevos.length) { const todo = [...nuevos, ...h].slice(0, 40); await guardar('cache/historial', todo); return todo; }
  return h;
}

export async function calcularRespuesta() {
  const ajustes = await obtener('config/ajustes', { modo: 'auto' });
  const base = { modo: ajustes.modo, inicio: SORTEO.inicioISO, actualizado: new Date().toISOString() };

  if (ajustes.modo === 'simulacion' && ajustes.simulacion) {
    const s = estadoSimulacion(ajustes.simulacion);
    return {
      ...base, fuente: 'Simulación de prueba', resultados: s.resultados, historial: s.historial,
      estado: s.terminado ? 'provisional' : 'en-directo', pedreaCompleta: true,
      aviso: 'Esto es una simulación con números inventados. No son los resultados reales.',
    };
  }

  if (ajustes.modo === 'manual') {
    const r = sanear(ajustes.manual?.resultados || {});
    return {
      ...base, fuente: 'Introducido por la organización', resultados: r,
      historial: ajustes.manual?.historial || [], estado: ajustes.manual?.estado || estadoDerivado(r),
      pedreaCompleta: r.pedrea.length >= TOTAL_PEDREA, actualizado: ajustes.manual?.actualizado || base.actualizado,
    };
  }

  // Modo automático
  if (Date.now() < INICIO - 5 * 60000) {
    return { ...base, fuente: null, resultados: resultadosVacios(), historial: [], estado: 'pendiente', pedreaCompleta: false };
  }
  const f = await mejorFuente();
  if (!f.resultados) {
    return {
      ...base, fuente: null, resultados: resultadosVacios(), historial: await obtener('cache/historial', []),
      estado: 'sin-datos', pedreaCompleta: false, fallos: f.fallos,
      aviso: 'Las fuentes de resultados aún no responden. Seguimos intentándolo cada pocos segundos.',
    };
  }
  if (f.importes) await guardar('cache/importes', { at: Date.now(), importes: f.importes });
  return {
    ...base, fuente: f.fuente, resultados: f.resultados, historial: await actualizarHistorial(f.resultados),
    estado: estadoDerivado(f.resultados, f.estado), pedreaCompleta: f.resultados.pedrea.length >= TOTAL_PEDREA || !!f.importes,
  };
}


/** Resultados con caché compartida (para no saturar las fuentes). */
export async function resultadosActuales() {
  const ttl = Date.now() > INICIO + 6 * 3600000 ? 120000 : 10000;
  const cache = await obtener('cache/resultados');
  const modo = (await obtener('config/ajustes', { modo: 'auto' })).modo;
  if (cache && Date.now() - cache.at < ttl && cache.modo === modo) return cache.data;
  const data = await calcularRespuesta();
  await guardar('cache/resultados', { at: Date.now(), modo: data.modo, data });
  return data;
}
