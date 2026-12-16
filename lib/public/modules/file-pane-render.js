import { bindFilePaneLinks, scrollFileHeading } from './file-pane-links.js';
import { paintFileReview } from './file-pane-review.js';
import { renderMarkdown, highlightCodeBlocks, renderMermaidBlocks } from './markdown.js';
import { renderHtmlPreview, isHtmlFile } from './html-preview.js';
import { renderPlantUmlPreview, cancelPlantUmlPreview, isPlantUmlFile } from './plantuml-preview.js';
import { renderCodeWithLineNumbers, renderLargeTextFile, mapExtToLanguage } from './file-viewer-source.js';
import { isPdfFile, renderPdfPreview, showPdfUnavailable, disposePdfPreview } from './file-pdf-preview.js';

export function filePreviewKind(path) {
  return /\.mdx?$/i.test(path) ? 'markdown' : isHtmlFile(path) ? 'html' : isPlantUmlFile(path) ? 'uml' : /\.svg$/i.test(path) ? 'svg' : isPdfFile(path) ? 'pdf' : null;
}
export function filePaneMarkdown(state) {
  if (filePreviewKind(state.resource.path) !== 'markdown' || state.error || state.binary || state.content == null ||
      (state.size || state.content.length) > 1024 * 1024) return null;
  var markdown = document.createElement('template');
  markdown.innerHTML = renderMarkdown(state.content);
  return markdown.content;
}

export function paintFilePane(body, state, markdownContent) {
  cancelPlantUmlPreview(state.instanceId);
  var path = state.resource.path, content = state.content || '', kind = filePreviewKind(path), scroll = body.scrollTop;
  if (kind === 'pdf' && state.resource.rendered && !state.error && state.binary) {
    renderPdfPreview(body, path, state.requestId);
    return;
  }
  disposePdfPreview(body);
  body.replaceChildren();
  if (kind === 'pdf' && state.error) { showPdfUnavailable(body, path, state.error); return; }
  if (state.error) { var error = document.createElement('div'); error.className = 'file-tree-error'; error.textContent = state.error; body.appendChild(error); return; }
  if (state.content == null && !state.binary) { body.textContent = 'Loading file…'; return; }
  if (state.binary) {
    if (state.imageUrl) { var image = document.createElement('img'); image.src = state.imageUrl; image.alt = path; body.appendChild(image); }
    else body.textContent = 'Binary file';
  } else if (state.diff && !state.presenting) {
    paintFileReview(body, state);
  } else if ((state.size || content.length) > 1024 * 1024) renderLargeTextFile(body, content, state.size);
  else if ((!state.resource.rendered && !state.presenting) || !kind || kind === 'pdf') renderCodeWithLineNumbers(body, content, path.split('.').pop());
  else if (kind === 'markdown') {
    var markdown = document.createElement('div'); markdown.className = 'file-viewer-markdown';
    markdown.appendChild(markdownContent); body.appendChild(markdown);
    Array.from(markdown.querySelectorAll('img')).forEach(function (image) {
      var src = image.getAttribute('src');
      if (src && !/^(https?:|data:|api\/file)/.test(src)) image.src = 'api/file?path=' + encodeURIComponent(path.replace(/[^/]*$/, '') + src);
    });
    bindFilePaneLinks(markdown, state);
    highlightCodeBlocks(markdown); renderMermaidBlocks(markdown);
  } else if (kind === 'html') renderHtmlPreview(body, content, path);
  else if (kind === 'uml') renderPlantUmlPreview(body, content, path, state.instanceId);
  else {
    var svg = document.createElement('img'); svg.className = 'file-viewer-svg-preview'; svg.alt = path;
    svg.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(content); body.appendChild(svg);
  }
  body.scrollTop = state.line ? Math.max(0, (state.line - 1) * 20 - 80) : scroll;
  if (kind === 'markdown' && state.heading && !state.presenting) scrollFileHeading(body, state.heading);
}
