// These DOM fixtures exercise message handling without a split host or a
// browser mutation queue. Provide the observer API for module initialisation.
function MutationObserver() {}
MutationObserver.prototype.observe = function () {};
MutationObserver.prototype.disconnect = function () {};

function installMutationObserver(test) {
  var original = Object.getOwnPropertyDescriptor(globalThis, 'MutationObserver');
  Object.defineProperty(globalThis, 'MutationObserver', {
    configurable: true, writable: true, value: MutationObserver,
  });
  test.after(function () {
    if (original) Object.defineProperty(globalThis, 'MutationObserver', original);
    else delete globalThis.MutationObserver;
  });
}

module.exports = { installMutationObserver: installMutationObserver };
