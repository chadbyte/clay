import { node } from './answer-view.js';
import { compile } from './answer-expression.js';
import { renderChatMath } from './markdown-math.js';

export function render(root, source) {
  var spec = JSON.parse(source);
  var vars = spec.variables === undefined ? {} : spec.variables;
  if (vars && (Object.hasOwn(vars, 'pi') || Object.hasOwn(vars, 'e'))) throw Error('Reserved variable');
  if (!vars || typeof vars !== 'object' || Array.isArray(vars) || Object.keys(vars).length > 32 ||
      Object.keys(vars).some(function (name) {
        return !/^[a-zA-Z][a-zA-Z0-9]{0,23}$/.test(name) ||
          !Number.isFinite(vars[name]) || Math.abs(vars[name]) > 1e9;
      })) throw Error('Invalid variables');
  var fn = compile(spec.expression);
  var result = fn(vars);
  var value = String(result);
  var texValue = value.replace(/e\+?(-?\d+)$/, '\\times 10^{$1}');
  var formula = node('span', '$' + fn.tex + ' = ' + texValue + '$');
  formula.className = 'clay-math';
  var output = node('output', spec.expression + ' = ' + value);
  root.append(formula, output);
  if (Object.keys(vars).length) {
    root.append(node('small', Object.keys(vars).map(function (name) {
      return name + ' = ' + vars[name];
    }).join(' · ')));
  }
  renderChatMath(root);
  return 'Equation';
}
