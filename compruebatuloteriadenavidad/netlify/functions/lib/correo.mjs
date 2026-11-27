// Envío de correos con Brevo (recomendado) o Resend.
// Variables: BREVO_API_KEY o RESEND_API_KEY, CORREO_REMITENTE y, opcional, CORREO_NOMBRE.
import { euros } from '../../../public/js/motor.js';

export function proveedorCorreo() {
  if (process.env.BREVO_API_KEY) return 'Brevo';
  if (process.env.RESEND_API_KEY) return 'Resend';
  return null;
}

export const correoActivo = () => !!(proveedorCorreo() && process.env.CORREO_REMITENTE);

export function urlWeb(req) {
  if (process.env.URL) return process.env.URL.replace(/\/$/, '');
  try { return new URL(req.url).origin; } catch { return ''; }
}

export async function enviarCorreo({ para, nombre, asunto, html, texto }) {
  if (!correoActivo()) throw new Error('El envío de correos no está configurado.');
  const remitente = process.env.CORREO_REMITENTE;
  const nombreRemitente = process.env.CORREO_NOMBRE || 'Comprueba tu Lotería de Navidad';
  let r;
  if (process.env.BREVO_API_KEY) {
    r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: remitente, name: nombreRemitente },
        to: [{ email: para, name: nombre || para }],
        subject: asunto, htmlContent: html, textContent: texto,
      }),
    });
  } else {
    r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: `${nombreRemitente} <${remitente}>`, to: [para], subject: asunto, html, text: texto }),
    });
  }
  if (!r.ok) {
    const detalle = await r.text().catch(() => '');
    throw new Error(`${proveedorCorreo()} respondió ${r.status}: ${detalle.slice(0, 200)}`);
  }
  return true;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function plantilla({ titulo, cuerpo, boton, enlace, pie = '' }) {
  return `<!doctype html><html lang="es"><body style="margin:0;background:#F3EFE6;font-family:Segoe UI,Arial,sans-serif;color:#231B19">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3EFE6;padding:24px 12px"><tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FBFAF6;border-radius:12px;overflow:hidden;border:1px solid #E2DACC">
      <tr><td style="background:#5E0F1C;padding:22px 28px;color:#FFF7EA">
        <div style="font-size:13px;color:#EBD9C2">Comprueba tu</div>
        <div style="font-family:Georgia,serif;font-size:22px;font-weight:bold">Lotería de Navidad 2026</div>
      </td></tr>
      <tr><td style="padding:28px">
        <h1 style="font-family:Georgia,serif;font-size:24px;line-height:1.25;margin:0 0 14px;color:#3B0912">${titulo}</h1>
        <div style="font-size:16px;line-height:1.55">${cuerpo}</div>
        ${boton ? `<p style="margin:26px 0 8px"><a href="${enlace}" style="background:#5E0F1C;color:#FFF7EA;text-decoration:none;padding:13px 22px;border-radius:6px;font-weight:bold;display:inline-block">${boton}</a></p>` : ''}
      </td></tr>
      <tr><td style="padding:16px 28px 24px;font-size:12px;color:#6B605B;border-top:1px solid #E2DACC">
        ${pie}Resultados orientativos: compruébalos siempre en la lista oficial de Loterías y Apuestas del Estado antes de cobrar o tirar un décimo.
      </td></tr>
    </table></td></tr></table></body></html>`;
}

export function correoBienvenida({ nombre, email, web }) {
  return {
    asunto: 'Tu cuenta para comprobar la Lotería de Navidad',
    html: plantilla({
      titulo: `Hola, ${esc(nombre)}`,
      cuerpo: `<p>Ya tienes cuenta en Comprueba tu Lotería de Navidad.</p>
        <p><strong>Tu usuario es este correo:</strong> ${esc(email)}<br>La contraseña es la que elegiste al registrarte. Si la olvidas, puedes crear una nueva desde la pantalla de entrada.</p>
        <p>Apunta tus décimos y participaciones. El martes 22 de diciembre los comprobaremos mientras se cantan y te escribiremos si alguno tiene premio.</p>`,
      boton: 'Apuntar mis números', enlace: `${web}/#/mis-decimos`,
    }),
    texto: `Hola, ${nombre}. Ya tienes cuenta en Comprueba tu Lotería de Navidad.\nTu usuario es este correo: ${email}. La contraseña es la que elegiste.\nApunta tus números en ${web}/#/mis-decimos`,
  };
}

export function correoRestablecer({ nombre, enlace }) {
  return {
    asunto: 'Crea una contraseña nueva',
    html: plantilla({
      titulo: 'Crea una contraseña nueva',
      cuerpo: `<p>Hola, ${esc(nombre)}. Has pedido cambiar la contraseña de tu cuenta.</p><p>El enlace sirve durante 1 hora y solo una vez. Si no lo has pedido tú, ignora este correo: tu contraseña sigue igual.</p>`,
      boton: 'Crear contraseña nueva', enlace,
    }),
    texto: `Hola, ${nombre}. Para crear una contraseña nueva abre este enlace (sirve 1 hora): ${enlace}\nSi no lo has pedido tú, ignora este correo.`,
  };
}

export function correoPremio({ nombre, premios, total, web, simulacion }) {
  const filas = premios.map((p) => `<tr>
      <td style="padding:10px 0;border-bottom:1px solid #E2DACC;font-family:Georgia,serif;font-size:22px;font-weight:bold;color:#3B0912">${p.numero}</td>
      <td style="padding:10px 0;border-bottom:1px solid #E2DACC;font-size:14px;color:#6B605B">${esc(p.conceptos)}${p.etiqueta ? `<br>${esc(p.etiqueta)}` : ''}</td>
      <td style="padding:10px 0;border-bottom:1px solid #E2DACC;text-align:right;font-weight:bold;color:#14704A">${euros(p.bruto, 2)}</td></tr>`).join('');
  const aviso = simulacion ? '<p style="background:#FFF6DF;border:1px solid #EBD49A;padding:10px;border-radius:6px"><strong>Prueba:</strong> esto es una simulación con números inventados.</p>' : '';
  return {
    asunto: `${simulacion ? '[Prueba] ' : ''}¡Te ha tocado! ${premios.length === 1 ? `El ${premios[0].numero} tiene premio` : `${premios.length} números con premio`}`,
    html: plantilla({
      titulo: '¡Te ha tocado!',
      cuerpo: `${aviso}<p>Hola, ${esc(nombre)}. Acaba de salir premio para ${premios.length === 1 ? 'uno de tus números' : 'varios de tus números'}:</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${filas}</table>
        <p style="margin-top:16px">En total llevas <strong>${euros(total, 2)}</strong> en premios. El sorteo puede seguir sumando.</p>`,
      boton: 'Ver mis décimos', enlace: `${web}/#/mis-decimos`,
      pie: `Recibes este correo porque tienes activados los avisos. Puedes quitarlos en <a href="${web}/#/cuenta" style="color:#5E0F1C">Mi cuenta</a>.<br>`,
    }),
    texto: `Hola, ${nombre}. Tienes premio:\n${premios.map((p) => `${p.numero}: ${euros(p.bruto, 2)} (${p.conceptos})`).join('\n')}\nTotal: ${euros(total, 2)}. ${web}/#/mis-decimos`,
  };
}

export function correoPrueba({ web }) {
  return {
    asunto: 'Correo de prueba: los envíos funcionan',
    html: plantilla({ titulo: 'Los envíos funcionan', cuerpo: '<p>Si lees esto, la web ya puede mandar bienvenidas, enlaces para cambiar la contraseña y avisos de premio.</p>', boton: 'Abrir la web', enlace: web }),
    texto: `Los envíos funcionan. ${web}`,
  };
}
