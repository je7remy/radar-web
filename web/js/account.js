// Paneles de cuenta y de avisos de la versión de GitHub Pages.
import * as cloud from './cloud.js';
import { confirmDialog, html, icon, plural, state, toast, when } from './core.js';
import * as push from './push.js';

const field = (label, name, type, complete, extra = '') => html`<label class="field block"><span>${label}</span><input name="${name}" type="${type}" required autocomplete="${complete}" ${extra}></label>`;

export function accountPanel() {
  const me = cloud.account(), mail = state.mail;
  if (me.email && mail === 'recovery') {
    return html`<section class="panel" id="account"><h2>Elige una contraseña nueva</h2><form id="renew" class="account-form">
      ${field('Contraseña nueva (10 caracteres o más)', 'password', 'password', 'new-password', html`minlength="10" maxlength="72"`)}<p class="error" role="alert"></p><button class="btn primary">Guardar contraseña</button></form></section>`;
  }
  if (me.email) {
    return html`<section class="panel" id="account"><h2>Tu cuenta</h2><div class="setting"><span class="break">${me.email}<small>${me.waiting ? `${plural(me.waiting, 'cambio', 'cambios')} por subir; se enviarán al volver la conexión.`
      : `Tu progreso se comparte con tus otros dispositivos.${me.at ? ` Sincronizado ${when(me.at)}.` : ''}`}</small></span><button class="btn" id="leave">Salir</button></div></section>`;
  }
  return html`<section class="panel" id="account"><h2>Tu cuenta</h2><p class="muted">${me.expired ? 'Tu sesión terminó. Vuelve a entrar para seguir sincronizando.' : 'Entra con el mismo correo en cada dispositivo y tu progreso, tus categorías y tus preferencias te siguen. Lo que ya marcaste aquí se conserva.'}</p>
    ${mail === 'error' && html`<p class="note bad">${icon('warn')}<span>Ese enlace ya no sirve. Entra con tu contraseña o pide otro.</span></p>`}
    <form id="enter" class="account-form">${field('Correo', 'email', 'email', 'username', html`autocapitalize="off" spellcheck="false" maxlength="200"`)}
      ${field('Contraseña', 'password', 'password', 'current-password', html`minlength="10" maxlength="72"`)}<p class="error" role="alert"></p><p class="muted" id="sent" role="status" hidden></p>
      <div class="row"><button class="btn primary">Entrar</button><button class="btn" type="button" id="create">Crear mi cuenta</button></div>
      <button class="link" type="button" id="forgot">Olvidé mi contraseña</button></form></section>`;
}

export function accountEvents(root, again) {
  const $ = (s) => root.querySelector(s), form = $('#enter'), renew = $('#renew');
  const busy = async (el, fn) => {
    const error = el.querySelector('.error'), buttons = [...el.querySelectorAll('button')];
    error.textContent = '';
    buttons.forEach((b) => { b.disabled = true; });
    try { await fn(); } catch (e) { error.textContent = e.message; } finally { buttons.forEach((b) => { b.disabled = false; }); }
  };
  const inside = async () => {
    state.mail = '';
    document.getElementById('banner').hidden = true;
    let text = 'Tu progreso ya está sincronizado';
    try { await cloud.sync(); } catch (e) { text = e.message; }
    toast(text);
    dispatchEvent(new Event('radar:changed'));
    again();
  };
  if ($('#leave')) {
    $('#leave').onclick = async () => {
      if (!await confirmDialog({ title: '¿Salir de tu cuenta?', action: 'Salir', text: 'Lo que ves aquí se queda en este navegador, pero deja de sincronizarse. También deja de recibir avisos con RADAR cerrado.' })) return;
      await push.disable(await cloud.devices().catch(() => [])).catch(() => {});
      await cloud.signOut();
      again();
    };
  }
  if (renew) renew.onsubmit = (e) => { e.preventDefault(); busy(renew, async () => { await cloud.newPassword(renew.password.value); toast('Contraseña guardada'); await inside(); }); };
  if (!form) return;
  const email = () => form.email.value.trim();
  form.onsubmit = (e) => { e.preventDefault(); busy(form, async () => { await cloud.signIn(email(), form.password.value); await inside(); }); };
  const sent = (text) => { $('#sent').hidden = false; $('#sent').textContent = text; };
  $('#create').onclick = () => {
    if (!form.reportValidity()) return;
    busy(form, async () => {
      if (await cloud.signUp(email(), form.password.value)) await inside();
      else sent(`Te enviamos un correo a ${email()}. Abre su enlace para terminar; si no lo ves, mira en spam.`);
    });
  };
  $('#forgot').onclick = () => {
    if (!form.email.reportValidity()) return;
    busy(form, async () => { await cloud.forgot(email()); sent('Si ese correo tiene cuenta, recibirás un enlace para cambiar la contraseña.'); });
  };
}

export function pushPanel(sub, devices) {
  const mine = sub && devices?.find((d) => d.endpoint === sub.endpoint), on = Boolean(mine?.active);
  const help = !cloud.signedIn() ? 'Entra en tu cuenta para activarlos en este dispositivo.' : !push.supported ? 'Este navegador no los admite. En iPhone y iPad, añade primero la página a la pantalla de inicio.'
    : devices === null ? 'No se pudo consultar tus dispositivos. Revisa la conexión.' : on ? 'Este dispositivo los recibe, aunque cierres RADAR.' : 'Actívalos en cada dispositivo donde quieras recibirlos.';
  return html`<div class="setting"><span>Avisos con RADAR cerrado<small>${help}</small></span><button class="btn ${!on && 'primary'}" id="device" ${(!cloud.signedIn() || !push.supported || devices === null) && 'disabled'}>${on ? 'Desactivar' : 'Activar'}</button></div>
    ${devices?.length > 0 && html`<ul class="devices">${devices.map((d) => html`<li><span><strong>${d.label}${d === mine && ' (este)'}</strong><small class="${!d.active && 'bad'}">${d.active ? `Registrado ${when(d.created_at)}` : 'Dejó de recibir avisos. Actívalo de nuevo desde ese dispositivo.'}</small></span>
      ${d !== mine && html`<button class="act" data-device="${d.id}" title="Quitar ${d.label}" aria-label="Quitar ${d.label}">${icon('trash')}</button>`}</li>`)}</ul>`}`;
}

export function pushEvents(root, sub, devices, again) {
  const button = root.querySelector('#device'), mine = sub && devices?.find((d) => d.endpoint === sub.endpoint && d.active);
  button.onclick = async () => {
    button.disabled = true;
    button.textContent = mine ? 'Desactivando…' : 'Conectando…';
    try {
      if (mine) { await push.disable(devices); toast('Este dispositivo ya no recibe avisos'); } else {
        await push.enable();
        const fresh = await push.current();
        cloud.pushTest(fresh.endpoint).then((r) => { if (!r.ok) toast('El dispositivo quedó registrado, pero el aviso de prueba no salió. Prueba a desactivar y activar.'); }).catch((e) => toast(e.message));
        toast('Listo. Te enviamos un aviso de prueba');
      }
    } catch (e) { toast(e.message); }
    again();
  };
  root.querySelectorAll('[data-device]').forEach((b) => { b.onclick = () => cloud.removeDevice(b.dataset.device).then(again, (e) => toast(e.message)); });
}
