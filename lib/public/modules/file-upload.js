import { store } from './store.js';
import { showToast } from './utils.js';
import { getWs } from './ws-ref.js';

export function uploadContext() {
  return JSON.stringify([store.get('currentSlug'), store.get('myUserId'), store.get('currentProjectOwnerId'),
    store.get('projectSplitViewSocketGeneration')]);
}

function status(text, action, handler) {
  var bar = document.getElementById('file-upload-status');
  bar.classList.toggle('hidden', !text);
  bar.replaceChildren();
  if (!text) return;
  var label = document.createElement('span');
  label.textContent = text;
  label.title = text;
  bar.appendChild(label);
  var button = document.createElement('button');
  button.type = 'button';
  button.textContent = action;
  button.addEventListener('click', handler);
  bar.appendChild(button);
}

async function upload(files, directory, expected) {
  if (store.get('fileUploadActive')) return showToast('An upload is already in progress.', 'warn');
  if (expected !== uploadContext()) return showToast('Project changed. Select the files again.', 'warn');
  var destination = directory === '.' ? 'project root' : directory;
  var uploaded = 0, skipped = 0, stopped = false, reason = '';
  store.set({ fileUploadActive: true });
  try {
    for (var i = 0; i < files.length && !stopped; i++) {
      if (expected !== uploadContext()) break;
      var file = files[i];
      var name = file.webkitRelativePath || file.name;
      status('Uploading ' + (i + 1) + ' of ' + files.length + ' to ' + destination, 'Stop', function () {
        stopped = true;
        status('Stopping after this file…', 'Dismiss', function () { status(''); });
      });
      if (file.size > 50 * 1024 * 1024) {
        skipped++;
        if (!reason) reason = name + ' exceeds 50 MiB.';
        continue;
      }
      var params = new URLSearchParams({ directory: directory, file: name,
        project: store.get('currentSlug'), account: store.get('myUserId') || '' });
      var response = await fetch('api/file/upload?' + params, { method: 'PUT', credentials: 'same-origin',
        redirect: 'error', headers: { 'X-Clay-Upload': '1', 'Content-Type': 'application/octet-stream' }, body: file });
      var result = await response.json();
      if (response.ok && result.ok) uploaded++;
      else {
        skipped++;
        if (!reason) reason = name + ' — ' + (result.error || 'Could not upload.');
        if (response.status === 403 || response.status === 429 || response.status >= 500) break;
      }
    }
  } catch (error) {
    reason = 'Connection interrupted. Check the destination before retrying.';
  } finally {
    store.set({ fileUploadActive: false });
    status('');
    if (expected === uploadContext()) {
      // Refresh only the destination. Clearing the whole tree discards
      // expanded folders while their listing requests are still in flight.
      var ws = getWs();
      if (uploaded && ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'fs_list', path: directory }));
      if (reason || stopped || skipped) {
        status(uploaded + ' of ' + files.length + ' uploaded. ' + (reason || 'Stopped.'), 'Dismiss', function () { status(''); });
      } else {
        showToast('Uploaded ' + uploaded + (uploaded === 1 ? ' file' : ' files') + ' to ' + destination);
      }
    }
  }
}

export function chooseProjectUpload(directory, folder, expected) {
  if (store.get('fileUploadActive')) return showToast('An upload is already in progress.', 'warn');
  if (expected !== uploadContext()) return showToast("Project changed. Select the folder again.", "warn");
  var input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  if (folder) input.webkitdirectory = true;
  input.addEventListener('change', function () {
    if (input.files.length) upload(Array.from(input.files), directory, expected);
  }, { once: true });
  input.click();
}
