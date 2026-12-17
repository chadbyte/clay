// A declaration and an actual exact-query method are both required.
var UNSUPPORTED = 'Force termination is not yet supported for this vendor';
function support(provider, handle) {
  var declared = require('./provider-contract').resolve(provider).forceTermination === true;
  if (!declared) return { supported: false, reason: UNSUPPORTED };
  if (!handle || typeof handle.forceStop !== 'function') return { supported: false, reason: 'Force termination is unavailable for this session runtime' };
  return { supported: true, scope: 'query-runtime', externalEffects: 'unconfirmed' };
}
function operation(provider, handle) {
  var state = support(provider, handle);
  if (!state.supported) throw new Error(state.reason);
  var method = handle.forceStop;
  return function () {
    var timer, effect;
    try { effect = method.call(handle); } catch (error) { effect = Promise.reject(error); }
    return Promise.race([Promise.resolve(effect), new Promise(function (resolve) {
      timer = setTimeout(function () { resolve(null); }, 6000);
    })]).then(function (result) {
      if (!result || result.status !== 'terminated' || result.scope !== 'query-runtime') {
        return { status: 'unconfirmed', scope: 'query-runtime', externalEffects: 'unconfirmed' };
      }
      return { status: 'terminated', scope: 'query-runtime', externalEffects: 'unconfirmed' };
    }).finally(function () { clearTimeout(timer); });
  };
}
module.exports = { support: support, operation: operation, UNSUPPORTED: UNSUPPORTED };

// Explicit adapter opt-in. Retiring a Clay query never proves provider exit.
function install(handle, cancel, close) {
  if (typeof cancel !== 'function' || typeof close !== 'function') throw new Error('Query retirement requires cancellation and closure.');
  var receipt;
  handle.retireQuery = function () {
    if (receipt) return receipt;
    var settle;
    receipt = new Promise(function (resolve) { settle = resolve; });
    var effects = [cancel, close].map(function (effect) {
      try { return Promise.resolve(effect.call(handle)); }
      catch (error) { return Promise.reject(error); }
    });
    Promise.all(effects).then(function (results) {
      if (results[0] && results[0].cancellation) {
        settle({ status: results[0].cancellation === 'rejected' ? 'rejected' : 'unconfirmed', scope: 'query-connection' });
        return;
      }
      settle({ status: 'retired', scope: 'query-connection' });
    }, function () { settle(null); });
    return receipt;
  };
  return handle;
}

function retirementSupport(provider, handle) {
  var hard = support(provider, handle);
  if (hard.supported) return hard;
  if (require('./provider-contract').resolve(provider).queryRetirement === true && handle && typeof handle.retireQuery === 'function') {
    return { supported: true, scope: 'query-connection', providerStop: 'unconfirmed', externalEffects: 'unconfirmed' };
  }
  return hard;
}

function retirementOperation(provider, handle) {
  var state = retirementSupport(provider, handle);
  if (state.scope !== 'query-connection') return operation(provider, handle);
  var retire = handle.retireQuery;
  return async function () {
    var timer;
    try {
      var result = await Promise.race([retire.call(handle), new Promise(function (resolve) {
        timer = setTimeout(function () { resolve(null); }, 6000);
      })]);
      var valid = result && result.scope === state.scope && (result.status === 'retired' || result.status === 'rejected');
      return { status: valid ? result.status : 'unconfirmed',
        scope: state.scope, externalEffects: 'unconfirmed' };
    } finally { clearTimeout(timer); }
  };
}
module.exports.retirement = { install: install, support: retirementSupport, operation: retirementOperation };
