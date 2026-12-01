import { regionFor } from './regions.mjs';

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const turnPattern = new RegExp(`^${uuid}$`);
const pinpointPattern = new RegExp(`^pp_(?:[0-7][0-9A-HJKMNP-TV-Z]{25}|${uuid})$`);
const agentPattern = /^a[0-9a-z]{1,3}$/;
const phases = new Set(['start', 'progress', 'end']);
const validId = (id, re) => typeof id === 'string' && re.test(id);
export const isPinpointId = (id) => validId(id, pinpointPattern);

export function validateActivity(event) {
  if (!event || typeof event !== 'object') return null;
  const { kind, regionId, capability, source, phase, turnId, agentId, pinpointIds, intensity, at } = event;
  if (kind !== 'activity' || !regionFor(regionId)?.capabilities.includes(capability) ||
      !phases.has(phase) || !['backend', 'simulated'].includes(source) || !Number.isSafeInteger(at) || at < 0 ||
      (turnId !== undefined && !validId(turnId, turnPattern)) ||
      (agentId !== undefined && !validId(agentId, agentPattern)) ||
      (intensity !== undefined && (!Number.isFinite(intensity) || intensity < 0 || intensity > 1)) ||
      (pinpointIds !== undefined && (!Array.isArray(pinpointIds) || pinpointIds.length > 100 ||
        !Array.from(pinpointIds).every(isPinpointId)))) return null;
  return { kind, regionId, capability, source, phase, at,
    ...(turnId !== undefined && { turnId }), ...(agentId !== undefined && { agentId }),
    ...(pinpointIds !== undefined && { pinpointIds: [...new Set(pinpointIds)] }),
    ...(intensity !== undefined && { intensity }) };
}

const toolCapabilities = new Map([
  ['take_screenshot', ['occipital_lobe', 'vision']],
  ['see_photo', ['occipital_lobe', 'vision']],
  ['read_window', ['parietal_lobe', 'spatial_layout']],
  ['list_windows', ['parietal_lobe', 'spatial_layout']],
  ['desktop_snapshot', ['parietal_lobe', 'spatial_layout']],
  ['pin_avatar', ['parietal_lobe', 'positioning']],
  ['draw', ['parietal_lobe', 'positioning']],
  ['act_in_app', ['cerebellum', 'motor']],
  ['pointer_drag', ['cerebellum', 'motor']],
  ['window_control', ['cerebellum', 'motor']],
  ['open', ['cerebellum', 'motor']],
  ['read_file', ['temporal_lobe', 'coding']],
  ['write_file', ['temporal_lobe', 'coding']],
  ['list_files', ['temporal_lobe', 'coding']],
  ['search_files', ['temporal_lobe', 'coding']],
  ['run_command', ['temporal_lobe', 'coding']],
  ['use_skill', ['temporal_lobe', 'language']],
  ['web_search', ['temporal_lobe', 'web_search']],
  ['web_fetch', ['temporal_lobe', 'language']],
  ['save_skill', ['temporal_lobe', 'learning']],
  ['plan_steps', ['frontal_lobe', 'planning']],
  ['send_agent', ['frontal_lobe', 'orchestration']],
  ['tell_agent', ['frontal_lobe', 'orchestration']],
  ['stop_agent', ['frontal_lobe', 'orchestration']],
]);

export function toolActivity(emit, name, phase, { turnId, agentId } = {}) {
  const assignment = toolCapabilities.get(name);
  if (!assignment) return;
  const [regionId, capability] = assignment;
  emit({ regionId, capability, phase, turnId, agentId });
}

export function coreActivity(emit, name, { turnId, pinpointIds }) {
  switch (name) {
    case 'lookup_started':
    case 'lookup_finished':
      return emit({ regionId: 'temporal_lobe', capability: 'memory_retrieval',
        phase: name === 'lookup_started' ? 'start' : 'end', turnId, pinpointIds });
    case 'history_unavailable':
      return emit({ regionId: 'temporal_lobe', capability: 'memory_retrieval', phase: 'progress', turnId });
    case 'web_search':
    case 'web_search_failed':
    case 'web_search_finished':
      return emit({ regionId: 'temporal_lobe', capability: 'web_search',
        phase: name === 'web_search' ? 'start' : 'end', turnId });
    case 'correction_pending':
    case 'correction_saved':
    case 'correction_needs_clarification':
    case 'subjective_framing_rewritten':
    case 'provenance_guarded':
      return emit({ regionId: 'central_core', capability: 'core_rule', phase: 'progress', turnId });
  }
}
