// Group actual accessible roles, including controls rendered inside pickers.
// Stable indices prevent literal prefix lookalikes and changing labels colliding.
function distinguish(entries, role) {
  var names = new Set();
  var ambiguous = entries.some(function (entry) {
    var value = entry.target[entry.key];
    if (typeof value !== 'string') return true;
    var label = value.replace(/\s+/g, ' ').trim();
    if (!label || names.has(label)) return true;
    names.add(label);
    return false;
  });
  if (!ambiguous) return;
  var families = new Set(entries.map(function (entry) { return entry.family; }));
  var nouns = {checkbox:'Checkbox', textbox:'Field', spinbutton:'Number', slider:'Slider', button:'Button', radio:'Option', tab:'Tab'};
  var noun = families.size === 1 ? entries[0].family : nouns[role] || 'Control';
  entries.forEach(function (entry, i) {
    var prefix = noun + ' ' + (i + 1) + ': ';
    var value = entry.target[entry.key];
    if (value === undefined || value === null) value = '';
    if (typeof value === 'string') {
      if (!value.startsWith(prefix)) entry.target[entry.key] = prefix + value;
      return;
    }
    // Both host and frame validate; never wrap an already numbered expression.
    if (value?.['@call'] === 'join' && value.args?.values?.length === 2 &&
        value.args.values[0] === prefix && !value.args.separator) return;
    entry.target[entry.key] = {'@call':'join',args:{values:[prefix,value]}};
  });
}

export function distinguishControls(components) {
  var roles = new Map(), filters = new Map();
  function add(role, target, key, family) {
    if (!target || typeof target !== 'object') throw Error('Invalid control label.');
    if (!roles.has(role)) roles.set(role, []);
    roles.get(role).push({target:target,key:key,family:family});
  }
  function control(role, component) {
    var accessible = component.accessibility;
    var target = accessible && accessible.label !== undefined && accessible.label !== null && accessible.label !== '' ? accessible : component;
    add(role, target, 'label', 'Control');
  }
  components.forEach(function (component) {
    if (!component || typeof component !== 'object') throw Error('Invalid control.');
    switch (component.component) {
      case 'Slider': control('slider', component); break;
      case 'CheckBox': control('checkbox', component); break;
      case 'TextField': control(component.variant === 'number' ? 'spinbutton' : 'textbox', component); break;
      case 'Tabs':
        if (Array.isArray(component.tabs)) component.tabs.forEach(function (tab) { add('tab',tab,'title','Tab'); });
        break;
      case 'ChoicePicker':
        var chips = component.displayStyle === 'chips';
        var multi = component.variant === 'multipleSelection';
        control(!chips && !multi ? 'radiogroup' : 'group', component);
        if (component.filterable) {
          // The official renderer supplies this field without a schema label.
          var filter = {label:'Filter options'};
          filters.set(component.id, filter);
          add('textbox',filter,'label','Filter');
        }
        if (Array.isArray(component.options)) component.options.forEach(function (option) {
          add(chips ? 'button' : multi ? 'checkbox' : 'radio',option,'label','Option');
        });
        break;
    }
  });
  roles.forEach(function (entries, role) { distinguish(entries, role); });
  return filters;
}

// Apply the bounded filter-name plan whenever a picker mounts or remounts.
export function alignRenderedNames(root, components) {
  var filters = distinguishControls(components);
  if (!filters.size) return;
  function update() {
    root.querySelectorAll('a2ui-choicepicker').forEach(function (picker) {
      var label = filters.get(picker.node?.componentId)?.label;
      var input = picker.querySelector('.a2ui-filter-input');
      if (input && typeof label === 'string' && input.getAttribute('aria-label') !== label) {
        input.setAttribute('aria-label',label);
      }
    });
  }
  var observer = new MutationObserver(update);
  observer.observe(root, {childList:true,subtree:true});
  update();
}
