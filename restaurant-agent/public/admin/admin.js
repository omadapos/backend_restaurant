/* global document, localStorage, fetch */

const LS = 'call_admin_token';

function getToken() {
  return document.getElementById('adminToken').value.trim();
}

function setErr(el, msg) {
  el.hidden = !msg;
  el.textContent = msg || '';
}

async function api(path, opts = {}) {
  const t = getToken();
  const r = await fetch(path, {
    ...opts,
    headers: {
      Authorization: `Bearer ${t}`,
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...opts.headers,
    },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data;
}

function fillForm(d) {
  document.getElementById('voice').value = d.voice || 'alloy';
  document.getElementById('openaiModel').value = d.openai_model || '';
  document.getElementById('earlyVad').value = d.early_vad_rms ?? 800;
  document.getElementById('domain').value = d.domain || '';
  document.getElementById('systemPrompt').value = d.system_prompt || '';
  document.getElementById('openaiKey').value = '';
  document.getElementById('telnyxKey').value = '';
  const hint = [];
  if (d.openai_api_key_set) hint.push(`OpenAI: ${d.openai_api_key_masked}`);
  if (d.telnyx_api_key_set) hint.push(`Telnyx: ${d.telnyx_api_key_masked}`);
  document.getElementById('keyHint').textContent = hint.length ? hint.join(' · ') : 'no configuradas en DB';
}

document.getElementById('btnLoad').addEventListener('click', async () => {
  const authErr = document.getElementById('authErr');
  const saveErr = document.getElementById('saveErr');
  setErr(authErr, '');
  setErr(saveErr, '');
  try {
    const d = await api('/admin/api/settings');
    document.getElementById('dbStatus').textContent = d.database ? 'PostgreSQL' : 'Solo .env';
    document.getElementById('dbStatus').classList.toggle('on', d.database);
    fillForm(d);
    document.getElementById('settingsPanel').hidden = false;
    if (document.getElementById('rememberToken').checked) {
      localStorage.setItem(LS, getToken());
    } else {
      localStorage.removeItem(LS);
    }
  } catch (e) {
    setErr(authErr, e.message);
  }
});

document.getElementById('btnSave').addEventListener('click', async () => {
  const saveErr = document.getElementById('saveOk');
  const saveErrEl = document.getElementById('saveErr');
  setErr(saveErrEl, '');
  saveErr.hidden = true;
  try {
    const body = {
      voice: document.getElementById('voice').value,
      openai_model: document.getElementById('openaiModel').value.trim(),
      early_vad_rms: document.getElementById('earlyVad').value,
      domain: document.getElementById('domain').value.trim(),
      system_prompt: document.getElementById('systemPrompt').value,
      openai_api_key: document.getElementById('openaiKey').value.trim(),
      telnyx_api_key: document.getElementById('telnyxKey').value.trim(),
    };
    const d = await api('/admin/api/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    });
    fillForm(d);
    saveErr.hidden = false;
    setTimeout(() => { saveErr.hidden = true; }, 2500);
  } catch (e) {
    setErr(saveErrEl, e.message);
  }
});

(function init() {
  const saved = localStorage.getItem(LS);
  if (saved) {
    document.getElementById('adminToken').value = saved;
    document.getElementById('rememberToken').checked = true;
  }
})();
