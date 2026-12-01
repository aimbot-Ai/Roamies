import { regions } from './regions.mjs';
import { mountNetwork } from './network.js';

const $ = (id) => document.getElementById(id);
const app = window.griffinApp;
const invoke = window.__TAURI__?.core?.invoke;
const views = [...document.querySelectorAll('[data-view]')];
const regionNames = new Map(regions.map(({ id, name }) => [id, name]));
const approvals = new Map();
const activity = new Map();
let view = 'neural', turnId = null, activeTurn = null, listening = false;
let searchRevision = 0, projectRevision = 0, modeRevision = 0;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function button(label, action) {
  const node = element('button', label);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
function status(text = '') { $('status').textContent = text; }
function open(name) {
  view = name;
  for (const item of views) {
    const selected = item.dataset.view === name;
    $(item.dataset.view).hidden = !selected;
    if (selected) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  if (name === 'projects') listProjects();
  if (name === 'search') $('query').focus();
}
for (const item of views) item.addEventListener('click', () => open(item.dataset.view));
$('toggle-nav').addEventListener('click', () => {
  const sidebar = $('sidebar');
  sidebar.hidden = !sidebar.hidden;
  $('toggle-nav').setAttribute('aria-expanded', String(!sidebar.hidden));
});
$('settings').addEventListener('click', () => invoke?.('open_griffin_settings').catch(() => status('Could not open Settings.')));
$('dismiss').addEventListener('click', () => { $('response').hidden = true; });
$('stop').addEventListener('click', () => {
  if (listening) app.send({ type: 'listen_cancel' });
  app.send({ type: 'menu', id: 'stop' });
});

for (const region of regions) {
  const row = element('li');
  row.id = `region-${region.id}`;
  row.style.setProperty('--region', region.color);
  row.tabIndex = -1;
  row.append(element('strong', region.name), element('p', region.responsibilities.join(', ')));
  $('region-list').append(row);
}
const network = mountNetwork($('network'), $('network-regions'), regions, (id) => {
  open('regions');
  $(`region-${id}`).focus();
});

async function syncMode(next) {
  const revision = ++modeRevision;
  const answer = await app.request(next ? 'session_mode_set' : 'session_mode_get', next ? { mode: next } : {});
  if (revision !== modeRevision) return;
  if (!answer.mode) {
    status(answer.errorCode === 'not_entitled' ? 'Work Mode is unavailable for this account.' : 'Could not load the conversation mode.');
    if (next) await syncMode();
    return;
  }
  $('mode').value = answer.mode;
  $('mode').disabled = false;
  views.find((item) => item.dataset.view === 'projects').hidden = answer.mode !== 'work';
  if (answer.mode !== 'work' && view === 'projects') open('neural');
}
$('mode').addEventListener('change', () => {
  const next = $('mode').value;
  $('mode').disabled = true;
  status();
  syncMode(next);
});
async function listProjects() {
  const revision = ++projectRevision;
  const result = await app.request('project_list');
  if (revision !== projectRevision) return;
  const list = $('project-list');
  list.replaceChildren();
  if (!result.projects?.length) {
    list.append(element('p', result.errorCode ? 'Could not load projects.' : 'No projects yet.'));
    return;
  }
  for (const project of result.projects) {
    const row = element('article'), details = element('div');
    const openProject = button(project.name, async () => {
      if (!details.hidden) {
        details.hidden = true;
        openProject.setAttribute('aria-expanded', 'false');
        return;
      }
      const loaded = await app.request('project_get', { projectId: project.id });
      details.replaceChildren(element('p', loaded.project
        ? ([...loaded.project.folders.map((folder) => folder.name), ...loaded.project.items.map((item) => item.title)].filter(Boolean).join(' · ') || 'No folders or items yet.')
        : 'Could not open the project.'));
      details.hidden = false;
      openProject.setAttribute('aria-expanded', 'true');
    });
    details.hidden = true;
    openProject.setAttribute('aria-expanded', 'false');
    row.append(openProject);
    if (project.description) row.append(element('p', project.description));
    row.append(details);
    list.append(row);
  }
}
$('project-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = $('project-name').value.trim();
  if (!name) return;
  const submit = event.currentTarget.querySelector('button');
  submit.disabled = true;
  status();
  const result = await app.request('project_create', { data: { name } });
  submit.disabled = false;
  if (result.project) {
    if ($('project-name').value.trim() === name) $('project-name').value = '';
    listProjects();
  } else status(result.errorCode === 'forbidden' ? 'This account cannot create projects.' : 'Could not create the project.');
});

async function search(type, query, section, revision, cursor) {
  const isChat = type === 'chat_search';
  const result = await app.request(type, isChat ? { query, cursor } : { search: { query, cursor } });
  if (revision !== searchRevision) return;
  if (!cursor) section.append(element('h2', isChat ? 'Conversations' : 'Memory'));
  if (!result.items?.length) section.append(element('p', result.errorCode ? 'Could not load results. Try searching again.' : 'No matches.'));
  for (const item of result.items ?? []) {
    const row = element('article');
    if (isChat) row.append(button(item.title, async () => {
      const result = await app.request('chat_node_get', { nodeId: item.id });
      if (revision !== searchRevision) return;
      const messages = result.node?.turns;
      row.querySelector('.conversation')?.remove();
      row.append(element('p', messages?.map(({ role, text }) => `${role === 'user' ? 'You' : 'Griffin'} — ${text}`).join('\n\n') || 'Conversation unavailable.', 'conversation'));
    }));
    else row.append(element('strong', item.title));
    row.append(element('p', item.snippet));
    section.append(row);
  }
  if (result.nextCursor) {
    const more = button('More results', () => {
      more.remove();
      search(type, query, section, revision, result.nextCursor);
    });
    section.append(more);
  }
}
$('search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const query = $('query').value.trim();
  if (!query) return;
  const revision = ++searchRevision;
  const chats = element('section'), memory = element('section');
  $('search-results').replaceChildren(chats, memory);
  search('chat_search', query, chats, revision);
  search('neural_search', query, memory, revision);
});

function renderApprovals() {
  $('approvals').replaceChildren(...[...approvals.values()].map(({ approvalId, summary }) => {
    const card = element('article');
    card.setAttribute('aria-label', 'Permission request');
    const answer = async (decision) => {
      accept.disabled = deny.disabled = true;
      const result = await app.request('approval_resolve', { approvalId, decision });
      if (result.status !== 'closed' && card.isConnected) {
        status('Could not resolve the request.');
        accept.disabled = deny.disabled = false;
      }
    };
    const accept = button('Accept', () => answer('allow'));
    const deny = button('Deny', () => answer('deny'));
    accept.className = 'accept';
    card.append(element('p', summary), accept, deny);
    return card;
  }));
}
function updateActivity() {
  const live = [...activity.values()];
  network.setActivity(live.map(({ regionId }) => regionId));
  const last = live.at(-1);
  $('activity').textContent = last
    ? `${regionNames.get(last.regionId)} · ${last.capability.replaceAll('_', ' ')}`
    : 'Central Core · Idle';
  $('ears').hidden = !listening;
  const control = live.some((event) => event.capability === 'motor' && event.phase === 'start');
  $('eyes').hidden = !live.some((event) => event.capability === 'vision' && event.phase === 'start');
  $('control').hidden = !control;
  $('stop').hidden = !control && !listening && !activeTurn && $('eyes').hidden;
}
$('composer').addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = $('prompt').value.trim();
  if (!text) return;
  $('submit').disabled = true;
  $('response').hidden = true;
  status('Sending…');
  await app.request('turn_submit', { text, attachmentIds: [] }, (answer) => {
    if (answer.status === 'accepted') {
      turnId = answer.turnId;
      if ($('prompt').value.trim() === text) $('prompt').value = '';
      $('reply').textContent = '';
      status('Thinking…');
    } else {
      $('submit').disabled = false;
      status(answer.status === 'busy' ? 'Griffin is already working.' : 'Could not send your message.');
    }
  });
});

let initialized = false;
window.addEventListener('griffin-app-message', ({ detail: message }) => {
  if (message.type === 'app_snapshot') {
    if (!initialized) status();
    activity.clear();
    activeTurn = message.activeTurn ?? null;
    listening = message.state?.listening === true;
    $('submit').disabled = !!activeTurn;
    if (turnId && activeTurn?.turnId === turnId) $('reply').textContent = activeTurn.text ?? '';
    approvals.clear();
    for (const item of message.state?.approvals ?? []) approvals.set(item.approvalId, item);
    renderApprovals();
    updateActivity();
    initialized = true;
    syncMode();
  }
  if (message.type === 'app_activity' && message.source === 'backend') {
    const key = `${message.turnId ?? ''}:${message.agentId ?? ''}:${message.capability}`;
    if (message.phase === 'end') activity.delete(key);
    else if (message.phase === 'start') activity.set(key, message);
    else if (!activity.has(key)) {
      activity.set(key, message);
      setTimeout(() => {
        if (activity.get(key) !== message) return;
        activity.delete(key);
        updateActivity();
      }, 650);
    }
    updateActivity();
  }
  if (message.type !== 'app_event') return;
  const { kind, payload } = message;
  if (kind === 'voice.listening') listening = payload.listening;
  if (kind === 'mode.changed') syncMode();
  if (kind === 'projects.changed' && view === 'projects') listProjects();
  if (kind === 'approval.opened') { approvals.set(payload.approvalId, payload); renderApprovals(); }
  if (kind === 'approval.closed') { approvals.delete(payload.approvalId); renderApprovals(); }
  if (kind === 'turn.started') {
    activeTurn = message;
    $('submit').disabled = true;
    syncMode();
  }
  if (kind === 'reply.delta' && message.turnId === turnId) {
    $('reply').textContent += payload.text;
    $('response').hidden = false;
    status();
  }
  if (kind === 'turn.finished') {
    if (activeTurn?.turnId === message.turnId) activeTurn = null;
    for (const [key, event] of activity) if (event.turnId === message.turnId) activity.delete(key);
    $('submit').disabled = false;
    if (message.turnId === turnId) {
      turnId = null;
      status(payload.outcome === 'error' ? 'Griffin could not finish. Check your model in Settings.' :
        payload.outcome === 'cancelled' ? 'Stopped.' : '');
    }
  }
  updateActivity();
});
if (!app) status('Open the desktop application to connect to Griffin.');
else {
  app.subscribe();
  const retry = setInterval(() => {
    if (initialized) clearInterval(retry);
    else {
      status('Waiting for Griffin to connect…');
      app.subscribe();
    }
  }, 1000);
}
