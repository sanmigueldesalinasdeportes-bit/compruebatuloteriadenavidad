// Función programada: cada minuto mira si algún número de algún usuario ha
// conseguido premio nuevo y le manda un correo (aunque no tenga la web abierta).
import { obtener, guardar, store, esAdmin } from './lib/comun.mjs';
import { resultadosActuales } from './lib/sorteo.mjs';
import { correoActivo, enviarCorreo, correoPremio } from './lib/correo.mjs';
import { SORTEO, calcular, reparto } from '../../public/js/motor.js';

const INICIO = Date.parse(SORTEO.inicioISO);

export default async () => {
  if (!correoActivo()) return;
  const ajustes = await obtener('config/ajustes', { modo: 'auto' });
  const modo = ajustes.modo;
  // En automático solo trabaja del 22 al 25 de diciembre
  if (modo === 'auto' && (Date.now() < INICIO - 60000 || Date.now() > INICIO + 3 * 864e5)) return;

  const data = await resultadosActuales();
  if (!data || data.estado === 'pendiente' || data.estado === 'sin-datos') return;
  const r = data.resultados;
  const pedreaSet = new Set(r.pedrea);
  const importes = modo === 'auto' ? (await obtener('cache/importes'))?.importes || {} : {};
  const web = (process.env.URL || '').replace(/\/$/, '');

  const { blobs } = await store().list({ prefix: 'usuarios/' });
  let enviados = 0;
  for (const b of blobs) {
    const u = await obtener(b.key);
    if (!u || u.avisosCorreo === false) continue;
    if (modo === 'simulacion' && !(await esAdmin(u))) continue; // las pruebas solo llegan a la administración
    const decimos = await obtener(`decimos/${u.id}`, []);
    if (!decimos.length) continue;

    const avisados = new Set((await obtener(`avisados/${u.id}`, { marcas: [] })).marcas);
    const nuevos = [];
    let total = 0;
    for (const d of decimos) {
      const c = calcular(d.numero, r, pedreaSet);
      let billete = c.billete;
      const conceptos = c.lineas.map((l) => l.nombre);
      if (importes[d.numero] > billete) { conceptos.push('Pedrea u otros premios'); billete = importes[d.numero]; }
      if (!billete) continue;
      const t = reparto(billete / 10, d.jugado);
      total += t.bruto;
      const marca = `${modo}:${d.id}:${billete}`;
      if (!avisados.has(marca)) { avisados.add(marca); nuevos.push({ numero: d.numero, etiqueta: d.etiqueta, conceptos: conceptos.join(', '), bruto: t.bruto }); }
    }
    if (!nuevos.length) continue;
    try {
      await enviarCorreo({ para: u.email, nombre: u.nombre, ...correoPremio({ nombre: u.nombre, premios: nuevos, total, web, simulacion: modo === 'simulacion' }) });
      await guardar(`avisados/${u.id}`, { marcas: [...avisados].slice(-500) });
      enviados++;
    } catch (e) {
      console.error(`Aviso a ${u.email} no enviado:`, e.message); // se reintenta en el siguiente minuto
    }
  }
  if (enviados) console.log(`Avisos de premio enviados: ${enviados}`);
};

export const config = { schedule: '* * * * *' };
