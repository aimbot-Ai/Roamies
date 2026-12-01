// Project requests from the app's windows: { type, requestId, projectId?, folderId?, itemId?, data? }, each answered
// to its window as <type>_result with the same requestId. Fields for the item itself go in data, apart from the envelope.
export const projectRequests = Object.freeze({
  project_list: 'list', project_get: 'get', project_create: 'create', project_update: 'update', project_delete: 'delete',
  project_folder_create: 'folderCreate', project_folder_update: 'folderUpdate', project_folder_move: 'folderMove', project_folder_delete: 'folderDelete',
  session_project_get: 'sessionProjects', session_project_link: 'sessionLink', session_project_unlink: 'sessionUnlink',
  pinpoint_project_link: 'pinpointLink', pinpoint_project_unlink: 'pinpointUnlink',
  project_item_create: 'itemCreate', project_item_update: 'itemUpdate', project_item_move: 'itemMove', project_item_delete: 'itemDelete',
});

const actions = {
  list: 'read', get: 'read', sessionProjects: 'read', create: 'create', delete: 'delete',
  sessionLink: 'link', sessionUnlink: 'link', pinpointLink: 'link', pinpointUnlink: 'link',
};

/**
 * Returns handle(m): true when m was a project request, answered or not. permitted(projectIds, action) says which of
 * the projects this app's account may do that with (null stands for one that isn't there yet); without it, none.
 */
export function createProjectIpc({ run, send, permitted = () => [], onError = () => {} }) {
  async function answer(op, input) {
    const action = actions[op] ?? 'update', { data } = input;
    if (op === 'list') {
      const result = await run(op, input);
      const allowed = new Set(permitted((result.projects ?? []).map(({ id }) => id), action));
      return result.projects ? { ...result, projects: result.projects.filter(({ id }) => allowed.has(id)) } : result;
    }
    if (op === 'sessionProjects') {
      const result = await run(op, input);
      return result.projectIds ? { ...result, projectIds: permitted(result.projectIds, action) } : result;
    }
    const projectIds = action === 'link' ? (Array.isArray(data?.projectIds) ? [...new Set(data.projectIds)] : [])
      : [op === 'create' ? null : input.projectId ?? null];
    if (permitted(projectIds, action).length !== projectIds.length) return { errorCode: 'forbidden' };
    const result = await run(op, input);
    return result.projectIds ? { ...result, projectIds: permitted(result.projectIds, 'read') } : result;
  }
  return (m) => {
    if (!Object.hasOwn(projectRequests, m.type)) return false;
    const { type, source, requestId, projectId, folderId, itemId, data } = m;
    if (typeof source !== 'string' || typeof requestId !== 'string' || !requestId || requestId.length > 80) return true;
    const reply = (result) => send(source, { type: `${type}_result`, requestId, ...result });
    answer(projectRequests[type], { projectId, folderId, itemId, data }).then(reply, (error) => {
      onError(error);
      reply({ errorCode: 'projects_unavailable' });
    });
    return true;
  };
}
