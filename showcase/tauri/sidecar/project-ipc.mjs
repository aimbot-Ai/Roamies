// Project requests from the app's windows: { type, requestId, projectId?, folderId?, itemId?, data? }, each answered
// to its window as <type>_result with the same requestId. Fields for the item itself go in data, apart from the envelope.
export const projectRequests = Object.freeze({
  project_list: 'list', project_get: 'get', project_create: 'create', project_update: 'update', project_delete: 'delete',
  project_folder_create: 'folderCreate', project_folder_update: 'folderUpdate', project_folder_move: 'folderMove', project_folder_delete: 'folderDelete',
  session_project_get: 'sessionProjects', session_project_link: 'sessionLink', session_project_unlink: 'sessionUnlink',
  pinpoint_project_link: 'pinpointLink', pinpoint_project_unlink: 'pinpointUnlink',
  project_item_create: 'itemCreate', project_item_update: 'itemUpdate', project_item_move: 'itemMove', project_item_delete: 'itemDelete',
});

/** Returns handle(m): true when m was a project request, answered or not. */
export function createProjectIpc({ run, send, onError = () => {} }) {
  return (m) => {
    if (!Object.hasOwn(projectRequests, m.type)) return false;
    const { type, source, requestId, projectId, folderId, itemId, data } = m;
    if (typeof source !== 'string' || typeof requestId !== 'string' || !requestId || requestId.length > 80) return true;
    const reply = (result) => send(source, { type: `${type}_result`, requestId, ...result });
    Promise.resolve().then(() => run(projectRequests[type], { projectId, folderId, itemId, data })).then(reply, (error) => {
      onError(error);
      reply({ errorCode: 'projects_unavailable' });
    });
    return true;
  };
}
