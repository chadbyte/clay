// Markdown accepts an open fence at EOF. Only start a live preview once
// the parsed code token has a matching closing line of its own.
import { store } from './store.js';
import { languages } from './answer-registry/catalog.js';
import { answerContext, sameAnswerContext } from './answer-renderers.js';

var streams = new WeakMap();

function completedPreview(token) {
  if (!languages.has((token.lang || '').split(/\s/)[0])) return false;
  var open = /^ {0,3}(`{3,}|~{3,})/.exec(token.raw);
  var end = /\n {0,3}(`{3,}|~{3,})[ \t]*\n?$/.exec(token.raw);
  return open && end && open[1][0] === end[1][0] && end[1].length >= open[1].length;
}

export function streamTokens(content, text, options) {
  if (options?.readOnly || !content.isConnected || store.get('replayingHistory') ||
      (options?.final && !streams.has(content)) || !/(`{3}|~{3})/.test(text)) return null;
  return [];
}

export function writeAnswer(content, html, tokens, final, render) {
  var previous = streams.get(content);
  streams.delete(content);
  if (!tokens?.some(completedPreview)) {
    content.innerHTML = html;
    return;
  }
  var template = document.createElement('template');
  template.innerHTML = html;
  var fragment = template.content;
  var blocks = fragment.querySelectorAll('pre > code');
  // Do not guess at token positions when raw HTML introduced other code.
  if (blocks.length !== tokens.length) {
    content.replaceChildren(fragment);
    return;
  }
  var retained = previous && sameAnswerContext(previous.identity) ? previous.slots : [];
  var slots = [], fresh = [];
  var cursor = content.firstChild;
  blocks.forEach(function (code, index) {
    var token = tokens[index];
    var lang = (token.lang || '').split(/\s/)[0];
    var pre = code.parentNode;
    if (pre.parentNode !== fragment || !completedPreview(token) ||
        !code.classList.contains('language-' + lang)) return;
    var old = retained[slots.length];
    if (old && old.host.parentNode === content && old.raw === token.raw.trimEnd()) {
      // Keep live hosts in place. Even a synchronous remove/reinsert
      // destroys a sandboxed frame and resets its local state.
      while (cursor && cursor !== old.host) {
        var next = cursor.nextSibling;
        cursor.remove();
        cursor = next;
      }
      while (fragment.firstChild !== pre) content.insertBefore(fragment.firstChild, old.host);
      pre.remove();
      cursor = old.host.nextSibling;
      slots.push(old);
    } else {
      var host = document.createElement('div');
      pre.replaceWith(host);
      host.appendChild(pre);
      slots.push({ host: host, raw: token.raw.trimEnd() });
      fresh.push(host);
    }
  });
  while (cursor) {
    var next = cursor.nextSibling;
    cursor.remove();
    cursor = next;
  }
  content.appendChild(fragment);
  if (!final && slots.length) streams.set(content, { slots: slots, identity: answerContext() });
  if (!final) fresh.forEach(function (host) { render(host); });
}
