// Shared input shapes for discovery and validation. Domain parsers check relationships
// such as ordered endpoints, valid tree topology and consistent coordinate systems.
var text = { type:'string', minLength:1 };
var name = { ...text, maxLength:60 };
var label = { ...text, maxLength:64 };
var object = { type:'object' };
var number = { type:'number' };
var scalar = { ...number, minimum:-1e9, maximum:1e9 };
function list(maxItems, items, minItems = 1) {
  return { type:'array', minItems, maxItems, items };
}
function tuple(...prefixItems) {
  return { type:'array', minItems:prefixItems.length, maxItems:prefixItems.length, prefixItems };
}
function shape(properties, required = Object.keys(properties)) {
  return { type:'object', properties, required };
}
function alternatives(properties, ...groups) {
  return { ...shape(properties, []), anyOf:groups.map(function (keys) { return {required:keys.split(' ')}; }) };
}
function plot(properties, required = Object.keys(properties)) {
  // The enclosing schema already validates the title, kind and optional version.
  return { ...shape({title:{},kind:{},rendererVersion:{},...properties},required), additionalProperties:false };
}
function values(limit, item, min) { return plot({ values:list(limit,item,min) }); }
function rectangularGrid(cell) {
  return plot({values:{...list(30,list(30,cell,2),2),rectangular:true}});
}
var grid = rectangularGrid(scalar);
var treeId = {...text,maxLength:64,pattern:'^[a-zA-Z0-9_-]+$'};
var tree = shape({ nodes:list(100,shape({id:treeId,label})), edges:list(150,tuple(treeId,treeId),0) });
export var variants = {
  'clay-tree': { syntax:{...tree,topology:{uniqueIds:true,uniqueEdges:true,acyclic:true,singleRoot:true,maxParents:1}},
    genealogy:{...tree,topology:{uniqueIds:true,uniqueEdges:true,acyclic:true}} },
  'clay-plot': {
    function:plot({expression:{...text,maxLength:256},min:scalar,max:{...scalar,greaterThan:'min'},
      parameters:{...object,forbidden:['x','pi','e'],maxProperties:32,additionalProperties:scalar}},['expression','min','max']),
    histogram:values(500,scalar),
    box:plot({values:{...list(500,tuple(label,scalar)),categoryGroups:[[0]]}}),
    interval:plot({values:{...list(100,{...tuple(label,scalar,scalar),orderedPairs:[[1,2]]}),uniqueLabelIndex:0}}),
    heatmap:plot({values:{...list(500,tuple(label,label,scalar)),categoryGroups:[[0],[1]],uniqueCoordinates:[0,1]}}),
    vector:values(400,tuple(scalar,scalar,scalar,scalar)),
    sankey:plot({values:{...list(100,tuple(label,label,{...scalar,minimum:0.000001})),categoryGroups:[[0,1]],maxCategories:40,acyclicEdges:[0,1]}}),
    contour:grid,
    surface:rectangularGrid({...number,minimum:-1000,maximum:1000}),
    scatter3d:values(24,list(3,{...number,minimum:-1000,maximum:1000},3))
  }
};
