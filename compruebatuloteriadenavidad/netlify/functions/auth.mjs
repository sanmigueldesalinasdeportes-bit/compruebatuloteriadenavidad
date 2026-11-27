import {
  json, error, leerJSON, obtener, guardar, borrar, hashPassword, comprobarPassword,
  crearToken, usuarioDesdePeticion, claveEmail, esAdmin, publico, id,
} from './lib/comun.mjs';
import crypto from 'node:crypto';
import { correoActivo, enviarCorreo, correoBienvenida, correoRestablecer, urlWeb } from './lib/correo.mjs';

const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default async (req) => {
  const ruta = new URL(req.url).pathname.replace(/^\/api\/auth\/?/, '');
  const m = req.method;

  if (ruta === 'config' && m === 'GET') return json({ correo: correoActivo() });

  if (ruta === 'registro' && m === 'POST') {
    const { nombre = '', email = '', password = '', avisosCorreo = true } = await leerJSON(req);
    const correo = String(email).trim().toLowerCase();
    if (String(nombre).trim().length < 2) return error('Escribe tu nombre (mínimo 2 letras).');
    if (!EMAIL_OK.test(correo)) return error('El correo no tiene un formato válido.');
    if (String(password).length < 8) return error('La contraseña debe tener al menos 8 caracteres.');
    const clave = claveEmail(correo);
    if (await obtener(`usuarios/${clave}`)) return error('Ya hay una cuenta con ese correo. Entra con tu contraseña.', 409);
    const u = {
      id: id(), clave, nombre: String(nombre).trim().slice(0, 60), email: correo,
      password: hashPassword(String(password)), creado: new Date().toISOString(), versionSesion: 1,
      avisosCorreo: avisosCorreo !== false,
    };
    await guardar(`usuarios/${clave}`, u);
    await guardar(`usuarios-id/${u.id}`, { clave });
    const meta = await obtener('config/meta', {});
    if (!meta.primerUsuario) await guardar('config/meta', { ...meta, primerUsuario: u.id });
    if (correoActivo()) {
      try { await enviarCorreo({ para: u.email, nombre: u.nombre, ...correoBienvenida({ nombre: u.nombre, email: u.email, web: urlWeb(req) }) }); }
      catch (e) { console.error('Bienvenida no enviada:', e.message); }
    }
    return json({ token: await crearToken(u), usuario: publico(u, await esAdmin(u)) }, 201);
  }

  if (ruta === 'entrar' && m === 'POST') {
    const { email = '', password = '' } = await leerJSON(req);
    const clave = claveEmail(email);
    const intentos = await obtener(`intentos/${clave}`, { n: 0, hasta: 0 });
    if (intentos.hasta > Date.now()) {
      const min = Math.ceil((intentos.hasta - Date.now()) / 60000);
      return error(`Demasiados intentos. Vuelve a probar en ${min} min.`, 429);
    }
    const u = await obtener(`usuarios/${clave}`);
    if (!u || !comprobarPassword(String(password), u.password)) {
      const n = intentos.n + 1;
      await guardar(`intentos/${clave}`, { n: n >= 5 ? 0 : n, hasta: n >= 5 ? Date.now() + 10 * 60000 : 0 });
      return error('Correo o contraseña incorrectos.', 401);
    }
    await borrar(`intentos/${clave}`);
    return json({ token: await crearToken(u), usuario: publico(u, await esAdmin(u)) });
  }

  if (ruta === 'olvide' && m === 'POST') {
    if (!correoActivo()) return error('La web no tiene configurado el envío de correos. Pide a la administración que te cree una contraseña nueva.', 503);
    const { email = '' } = await leerJSON(req);
    const respuesta = json({ ok: true, mensaje: 'Si ese correo tiene cuenta, te hemos enviado un enlace. Mira también en la carpeta de spam.' });
    const clave = claveEmail(email);
    const u = await obtener(`usuarios/${clave}`);
    if (!u) return respuesta; // no se revela si el correo existe
    const limite = await obtener(`intentos-reset/${clave}`);
    if (limite && Date.now() - limite.at < 120000) return respuesta;
    await guardar(`intentos-reset/${clave}`, { at: Date.now() });
    const token = crypto.randomBytes(24).toString('base64url');
    await guardar(`reset/${hashToken(token)}`, { clave, exp: Date.now() + 3600000 });
    try {
      await enviarCorreo({ para: u.email, nombre: u.nombre, ...correoRestablecer({ nombre: u.nombre, enlace: `${urlWeb(req)}/#/restablecer?t=${token}` }) });
    } catch (e) { console.error('Correo de contraseña no enviado:', e.message); return error('No se ha podido enviar el correo. Inténtalo de nuevo en unos minutos.', 502); }
    return respuesta;
  }

  if (ruta === 'restablecer' && m === 'POST') {
    const { token = '', nueva = '' } = await leerJSON(req);
    if (String(nueva).length < 8) return error('La nueva contraseña debe tener al menos 8 caracteres.');
    const k = `reset/${hashToken(String(token))}`;
    const r = await obtener(k);
    if (!r || r.exp < Date.now()) return error('El enlace ha caducado o ya se usó. Pide uno nuevo desde «He olvidado mi contraseña».', 400);
    const u = await obtener(`usuarios/${r.clave}`);
    if (!u) return error('Esa cuenta ya no existe.', 404);
    u.password = hashPassword(String(nueva));
    u.versionSesion = (u.versionSesion || 1) + 1;
    await guardar(`usuarios/${r.clave}`, u);
    await borrar(k);
    await borrar(`intentos/${r.clave}`);
    return json({ token: await crearToken(u), usuario: publico(u, await esAdmin(u)) });
  }

  const u = await usuarioDesdePeticion(req);
  if (!u) return error('Tu sesión ha caducado. Vuelve a entrar.', 401);

  if (ruta === 'yo' && m === 'GET') return json({ usuario: publico(u, await esAdmin(u)) });

  if (ruta === 'perfil' && m === 'PUT') {
    const { nombre, avisosCorreo } = await leerJSON(req);
    if (nombre !== undefined) {
      if (String(nombre || '').trim().length < 2) return error('Escribe tu nombre (mínimo 2 letras).');
      u.nombre = String(nombre).trim().slice(0, 60);
    }
    if (typeof avisosCorreo === 'boolean') u.avisosCorreo = avisosCorreo;
    await guardar(`usuarios/${u.clave}`, u);
    return json({ usuario: publico(u, await esAdmin(u)) });
  }

  if (ruta === 'password' && m === 'PUT') {
    const { actual = '', nueva = '' } = await leerJSON(req);
    if (!comprobarPassword(String(actual), u.password)) return error('La contraseña actual no es correcta.', 401);
    if (String(nueva).length < 8) return error('La nueva contraseña debe tener al menos 8 caracteres.');
    u.password = hashPassword(String(nueva));
    u.versionSesion = (u.versionSesion || 1) + 1; // cierra las demás sesiones
    await guardar(`usuarios/${u.clave}`, u);
    return json({ token: await crearToken(u), ok: true });
  }

  if (ruta === 'cuenta' && m === 'DELETE') {
    await borrar(`decimos/${u.id}`);
    await borrar(`avisados/${u.id}`);
    await borrar(`usuarios-id/${u.id}`);
    await borrar(`usuarios/${u.clave}`);
    return json({ ok: true });
  }

  return error('Ruta no encontrada.', 404);
};

export const config = { path: '/api/auth/*' };
