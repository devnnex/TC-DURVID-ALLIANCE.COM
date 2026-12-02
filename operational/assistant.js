/* Olivia lives exclusively in the three administrative panels. Secrets stay in Oracle. */
(() => {
  'use strict';
  const branch = window.BRANCH_CONFIG?.slug;
  if (document.body.dataset.page !== 'admin' || !['cafeteria', 'cocteleria', 'gcobarf'].includes(branch)) return;
  const source = new URL(document.currentScript.src);
  const host = document.createElement('div');
  host.id = 'olivia-assistant';
  const shadow = host.attachShadow({mode: 'open'});
  const style = document.createElement('link');
  style.rel = 'stylesheet'; style.href = new URL('assistant.css' + source.search, source).href;
  const icon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5c1.1 5.7 2.8 7.4 8.5 8.5-5.7 1.1-7.4 2.8-8.5 8.5-1.1-5.7-2.8-7.4-8.5-8.5 5.7-1.1 7.4-2.8 8.5-8.5Z"/></svg>';
  const shell = document.createElement('div');
  shell.innerHTML = `<button class="launcher" type="button" aria-label="Abrir asistente IA Olivia" aria-haspopup="dialog" aria-expanded="false" hidden><span class="launcher-orb">${icon}</span><span>Olivia<small>Tu asistente personal</small></span><svg class="launcher-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>
    <dialog aria-labelledby="olivia-title" class="panel">
      <div class="panel-inner">
        <header class="header"><div class="avatar">${icon}</div><div class="identity"><h2 id="olivia-title">Olivia <span>IA</span></h2><p class="business"></p></div><div class="window-actions"><button class="icon-button new-chat" type="button" aria-label="Nueva conversación" title="Nueva conversación"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M15 3l6 6M10 14l1-5 7-7 4 4-7 7-5 1Z"/></svg></button><button class="icon-button close" type="button" aria-label="Cerrar asistente"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg></button></div></header>
        <div class="context"><span class="status-dot" aria-hidden="true"></span><span class="context-label">Tu espacio de trabajo</span><span class="context-section"></span></div>
        <div class="conversation" role="log" aria-label="Conversación con Olivia" aria-live="polite" aria-relevant="additions text" tabindex="0">
          <section class="welcome"><div class="welcome-icon">${icon}</div><span class="overline">Todo tu negocio, a mano.</span><h3>¿Qué resolvemos hoy?</h3><p>Desde una duda rápida hasta el paso a paso. Te ayudo a entender cada sección de <span class="welcome-business"></span>.</p><div class="suggestions" aria-label="Ideas para comenzar"></div><details class="section-browser"><summary><span>Explorar secciones</span><span class="section-count"></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><div class="topic-grid" aria-label="Secciones de este negocio"></div></details><div class="welcome-note">Una conversación para este negocio. A tu ritmo.</div></section>
        </div>
        <div class="feedback" role="status" aria-live="polite" hidden><span></span><button type="button" class="retry" hidden>Reintentar</button></div>
        <form class="composer"><label class="sr-only" for="olivia-message">Tu pregunta para Olivia</label><div class="input-wrap"><textarea id="olivia-message" name="message" rows="1" maxlength="2000" placeholder="Pregúntale a Olivia…" required></textarea><button class="send" type="submit" aria-label="Enviar pregunta"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg></button></div><div class="composer-note"><span>Respuestas claras, sin complicaciones.</span><span class="counter">0 / 2000</span></div></form>
        <footer>Revisa los datos importantes en su sección.</footer>
      </div>
    </dialog>`;
  shadow.append(style, shell); document.body.append(host);
  if (branch === 'gcobarf') host.setAttribute('data-theme', 'blue');
  const $ = selector => shadow.querySelector(selector);
  const panel = $('.panel'), launcher = $('.launcher'), log = $('.conversation'), welcome = $('.welcome'), input = $('textarea');
  launcher.title = 'Abrir Olivia';
  $('.business').textContent = window.BRANCH_CONFIG.name;
  let messages = [], busy = false, generation = 0, session = '', lastFailed = false, topicSignature = '';
  const labels = {dashboard:'Inicio', accounts:'Cuentas', tips:'Propinas', inventory:branch === 'gcobarf'?'Macro de insumos':'Menú Digital', materials:'Macro de Insumos', costing:'Costo de productos', movements:'Movimientos', income:'Ventas', menu:'Mesas y QR', users:'Usuarios', brand:'Marca', customers:branch === 'gcobarf'?'Clientes y cartera':'CRM clientes', supplies:'Compras y proveedores', kitchen:'Cocina y comandas', cash:'Caja'};
  function availableSections() {
    return Object.fromEntries([...document.querySelectorAll('.admin-sidebar nav a[href^="#"]')].flatMap(link => {
      const id = link.getAttribute('href').slice(1);
      return Object.hasOwn(labels, id) && !link.hidden && getComputedStyle(link).display !== 'none' && !link.closest('[hidden]') ? [[id, link]] : [];
    }));
  }
  function sectionLabel(id, link = availableSections()[id]) {
    if (!link) return labels[id] || id;
    const copy = link.cloneNode(true); copy.querySelectorAll('svg,[role="status"],.nav-request-badge').forEach(node => node.remove());
    return copy.textContent.trim().replace(/\s+/g, ' ') || labels[id];
  }
  function renderTopics(sections) {
    const signature = JSON.stringify(Object.entries(sections).map(([id, link]) => [id, sectionLabel(id, link)]));
    if (signature === topicSignature) return;
    topicSignature = signature; $('.topic-grid').replaceChildren();
    $('.section-count').textContent = Object.keys(sections).length;
    for (const [id, link] of Object.entries(sections)) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'topic-button'; button.dataset.topic = id;
      const graphic = link.querySelector('svg')?.cloneNode(true); if (graphic) { graphic.removeAttribute('id'); graphic.setAttribute('aria-hidden', 'true'); button.append(graphic); }
      const label = document.createElement('span'); label.textContent = sectionLabel(id, link); button.append(label);
      button.onclick = () => { if (busy) return; input.value = 'Explícame qué puedo hacer en ' + sectionLabel(id) + ' y cómo empezar en este negocio.'; void send(); };
      $('.topic-grid').append(button);
    }
  }
  function currentContext() {
    const section = location.hash.slice(1), sections = availableSections();
    const name = window.AllianceBrand?.name || window.BRANCH_CONFIG.name;
    $('.business').textContent = name; $('.welcome-business').textContent = name;
    $('.context-section').textContent = sections[section] ? sectionLabel(section, sections[section]) : 'Panel administrativo';
    $('.context-label').textContent = navigator.onLine ? 'Tu espacio de trabajo' : 'Sin conexión';
    $('.context').classList.toggle('offline', !navigator.onLine);
    renderTopics(sections);
  }
  function feedback(text = '', retry = false) {
    $('.feedback span').textContent = text; $('.feedback').hidden = !text; $('.retry').hidden = !retry;
  }
  function scroll() { log.scrollTo({top: messages.length ? log.scrollHeight : 0, behavior: 'auto'}); }
  function addMessage(role, text, sections = []) {
    const row = document.createElement('article'); row.className = 'message ' + role;
    const name = document.createElement('span'); name.className = 'message-name'; name.textContent = role === 'assistant' ? 'Olivia' : 'Tú';
    const body = document.createElement('div'); body.className = 'bubble';
    // Text nodes prevent model-generated HTML or links from executing.
    for (const paragraph of text.split(/\n\s*\n/)) {
      const p = document.createElement('p');
      for (const [i, part] of paragraph.split(/\*\*([^*]+)\*\*/g).entries()) {
        const node = i % 2 ? document.createElement('strong') : document.createTextNode(part);
        if (i % 2) node.textContent = part;
        p.append(node);
      }
      body.append(p);
    }
    row.append(name, body);
    const allowed = availableSections();
    for (const id of [...new Set(sections)].slice(0, 3)) {
      if (!allowed[id]) continue;
      const button = document.createElement('button'); button.type = 'button'; button.className = 'section-link'; button.textContent = 'Ir a ' + sectionLabel(id, allowed[id]) + ' ↗';
      button.onclick = () => {
        const target = availableSections()[id];
        if (!target) { feedback('Ese apartado ya no está disponible con tu acceso actual.'); return; }
        panel.close(); target.click(); target.focus({preventScroll: true});
      };
      row.append(button);
    }
    log.append(row); scroll();
  }
  function reset() {
    generation++; messages = []; busy = false; lastFailed = false;
    log.querySelectorAll('.message,.thinking').forEach(node => node.remove());
    welcome.hidden = false; input.value = ''; input.style.height = ''; input.readOnly = false;
    log.scrollTop = 0; $('.section-browser').open = false;
    $('.send').disabled = false; $('.counter').textContent = '0 / 2000'; log.removeAttribute('aria-busy'); feedback();
  }
  function syncSession() {
    const user = window.OracleDb?.user?.();
    const context=window.OracleDb?.identity?.(),locationId=context?.location,access=context?.context;
    const identity = user && user.role !== 'waiter' ? JSON.stringify([branch,user.id,locationId,access?.user?.business_id,access?.is_owner,access?.roles?.[locationId],access?.permissions?.[locationId]]) : '';
    if (identity !== session) { reset(); session = identity; }
    launcher.hidden = !session;
    if (!session && panel.open) panel.close();
  }
  async function send(retry = false) {
    if (busy) return;
    syncSession(); if (!session) return;
    if (window.OracleDb?.isDemo) { feedback('La demostración utiliza datos de ejemplo. Entra a tu negocio con tu usuario para conversar con Olivia.'); return; }
    if (!navigator.onLine) { feedback('Necesito internet para responder. Puedes continuar trabajando en las secciones disponibles sin conexión.', lastFailed); return; }
    const text = input.value.trim();
    if (!retry && !text) { input.focus(); return; }
    if (!retry) {
      // A failed question remains editable; a new question replaces it in model history.
      if (lastFailed && messages.at(-1)?.role === 'user') messages.pop();
      messages.push({role: 'user', content: text}); addMessage('user', text);
      input.value = ''; input.style.height = ''; $('.counter').textContent = '0 / 2000';
    }
    if (!messages.length) return;
    welcome.hidden = true; busy = true; lastFailed = false; feedback(); $('.send').disabled = true; input.readOnly = true;
    log.setAttribute('aria-busy', 'true');
    const thinking = document.createElement('div'); thinking.className = 'thinking'; thinking.setAttribute('role', 'status'); thinking.innerHTML = '<i></i><i></i><i></i><span>Olivia está preparando una explicación…</span>'; log.append(thinking); scroll();
    const requestGeneration = generation;
    try {
      // Keep complete turns and a bounded context. No conversation is stored in browser storage.
      let history = messages.slice(-11);
      while (history.length > 1 && history.reduce((n, m) => n + m.content.length, 0) > 15000) history = history.slice(2);
      const result = await window.OracleDb.assistantChat({branch, messages: history, section: location.hash.slice(1), sections: Object.keys(availableSections())});
      if (generation !== requestGeneration) return;
      if (result?.scope?.branch !== branch) throw Error('No pude verificar el negocio de esta respuesta. Vuelve a intentarlo.');
      if (typeof result?.answer !== 'string' || !result.answer.trim() || result.answer.length > 6000) throw Error('No pude completar la respuesta. Inténtalo de nuevo.');
      messages.push({role: 'assistant', content: result.answer.slice(0, 3000)});
      addMessage('assistant', result.answer, Array.isArray(result.sections) ? result.sections.filter(id => typeof id === 'string' && Object.hasOwn(labels, id)) : []);
    } catch (error) {
      if (generation !== requestGeneration) return;
      lastFailed = true;
      feedback(error?.status === 401 ? 'Tu sesión terminó. Vuelve a iniciar sesión para continuar.' : error?.message || 'No pude conectar. Revisa tu conexión y vuelve a intentarlo.', error?.status !== 401);
    } finally {
      thinking.remove();
      if (generation === requestGeneration) {
        busy = false; $('.send').disabled = false; input.readOnly = false; log.removeAttribute('aria-busy');
        if (panel.open) input.focus({preventScroll: true}); scroll();
      }
    }
  }
  const prompts = branch === 'gcobarf' ? ['¿Cómo programo una entrega?', 'Explícame la hoja de producción', '¿Cómo registro un abono?', '¿Dónde veo mis ventas?'] : ['¿Cómo agrego un producto al menú?', 'Explícame las mermas con un ejemplo', '¿Cómo funciona la Macro de Insumos?', '¿Dónde veo las estadísticas de ventas?'];
  for (const prompt of prompts) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = prompt;
    button.onclick = () => { input.value = prompt; void send(); }; $('.suggestions').append(button);
  }
  launcher.onclick = () => { syncSession(); if (!session) return; currentContext(); panel.showModal(); launcher.setAttribute('aria-expanded', 'true'); input.focus(); scroll(); };
  $('.close').onclick = () => panel.close();
  panel.addEventListener('close', () => { launcher.setAttribute('aria-expanded', 'false'); if (!launcher.hidden) launcher.focus({preventScroll: true}); });
  panel.addEventListener('click', event => { if (event.target === panel) { const r = panel.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) panel.close(); } });
  $('.new-chat').title = 'Borrar conversación y empezar de nuevo';
  $('.new-chat').onclick = () => { reset(); input.focus(); };
  $('.retry').onclick = () => { if (lastFailed) void send(true); };
  $('.composer').onsubmit = event => { event.preventDefault(); void send(); };
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 110) + 'px'; $('.counter').textContent = input.value.length + ' / 2000'; });
  input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && matchMedia('(min-width: 601px)').matches) { event.preventDefault(); void send(); } });
  window.addEventListener('hashchange', currentContext);
  document.addEventListener('alliance-brand-updated', currentContext);
  window.addEventListener('online', currentContext); window.addEventListener('offline', currentContext);
  window.addEventListener('alliance-session-verified', syncSession);
  window.addEventListener('alliance-logout', () => { reset(); session = ''; launcher.hidden = true; if (panel.open) panel.close(); });
  // Login and offline session restoration can complete after this script loads.
  document.addEventListener('submit', event => { if (event.target.id === 'loginForm') setTimeout(syncSession, 500); }, true);
  const observer = new MutationObserver(() => syncSession());
  const login = document.querySelector('#adminLogin'); if (login) observer.observe(login, {attributes: true, attributeFilter: ['hidden', 'style', 'class']});
  let topicFrame;
  const menu = document.querySelector('.admin-sidebar nav');
  if (menu) new MutationObserver(() => { if (!panel.open || topicFrame) return; topicFrame = requestAnimationFrame(() => { topicFrame = null; currentContext(); }); }).observe(menu, {childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style']});
  syncSession(); currentContext();
})();
