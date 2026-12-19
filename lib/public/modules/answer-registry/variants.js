import { citationSchemas } from './citations.js';
import { smilesSchema } from './smiles.js';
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

import { mathModes, geometryInputs, geometryModes } from './math-modes.js';

var productMatrix = {...list(16,list(16,number)),rectangular:true};
var matrix = {...list(12,list(12,number)),rectangular:true};
var pair = tuple(number,number);
var component = {...number,minimum:-1e12,maximum:1e12};
var operand = tuple(component,component);
var unitGroups = [['km','m','cm','mm','ft','in'],['kg','g','mg'],['h','min','s','ms']];
var units = {enum:unitGroups.flat()};
var substance = shape({
  formula:{...text,maxLength:80,pattern:'^[A-Za-z0-9()·.]+$'},
  smiles:smilesSchema,charge:{...text,maxLength:2,pattern:'^[0-9]?[+-]$'},isotope:{type:'integer',minimum:1,maximum:999}
},['formula']);
var passage = {...text,maxLength:3000};
var reading = {
  ...shape({
    original:passage,location:{...text,maxLength:200},translation:passage,
    translations:{type:'array',items:shape({text:passage,language:{...text,maxLength:50}},['text'])},
    notes:list(30,{...text,maxLength:1000},0)
  },['original']),
  exclusiveInputs:[['translation'],['translations']]
};
var atomCoordinate = {numericString:{type:'number',minimum:-100000,maximum:100000},type:['number','string'],pattern:'^[-+]?[0-9]+([.][0-9]+)?$',minimum:-100000,maximum:100000};
var atomTag = {...text,maxLength:12,pattern:'^[a-zA-Z0-9.?!_-]+$'};
var atom = {
  type:'array',minItems:4,maxItems:7,
  prefixItems:[{...text,maxLength:2,pattern:'^[A-Za-z]+$'},atomCoordinate,atomCoordinate,atomCoordinate],
  remainingItems:atomTag
};
var id = {...text,maxLength:30,pattern:'^[A-Za-z][A-Za-z0-9]*$'};
var position = {...number,minimum:-100,maximum:100};
var vertex = shape({x:position,y:position});
var parents = shape({points:tuple(id,id)});
var functionPlot = variants['clay-plot'].function;
var linkedPlot = shape({
  point:id,axis:{enum:['x','y']},
  parameter:{...text,maxLength:24,pattern:'^(?!(?:x|pi|e|constructor|prototype|abs|sin|cos|tan|sqrt|exp|log)$)[a-zA-Z][a-zA-Z0-9]*$'},
  plot:{
    ...functionPlot,required:['title','kind',...functionPlot.required],
    properties:{...functionPlot.properties,title:{...text,maxLength:120},kind:{enum:['function']},rendererVersion:{enum:[1]}}
  }
});
var construction = {
  ...shape({type:text,id,label:{...text,maxLength:20,pattern:'^[A-Za-z0-9]+$'}},['id','type']),
  byField:{field:'type',cases:{
    point:vertex,freePoint:vertex,line:parents,segment:parents,circle:shape({center:id,through:id}),
    intersection:shape({first:id,second:id,index:{enum:[0,1]}},['first','second']),
    perpendicular:shape({point:id,line:id}),
    measurement:{
      ...alternatives({first:id,second:id,points:list(20,id,2),measure:{enum:['angle','distance','area']}},'points','first second'),
      exclusiveInputs:[['points'],['first','second']],
      when:{field:'measure',equals:'angle',then:shape({points:tuple(id,id,id)}),
        otherwise:{when:{field:'measure',equals:'area',then:shape({points:list(20,id,3)}),
          otherwise:shape({points:tuple(id,id)},[])}}}
    }
  }}
};
variants['clay-academic'] = {
  math:{
    dimensions:[
      {left:'a',right:'b',relation:'product'},
      {left:'matrix',right:'other',relation:'product',operations:['multiply']},
      {left:'matrix',right:'other',relation:'equal',operations:['add','subtract']},
      {left:'matrix',relation:'square',operations:['det','inv']}
    ],
    when:{field:'operation',oneOf:['add','subtract','multiply'],then:{required:['other']}},
    forbidden:geometryInputs, exclusiveInputs:mathModes, ...alternatives({
    expression:{...text,maxLength:256},variables:{...object,additionalProperties:number},derivative:{...text,maxLength:128},variable:{...text,maxLength:1,pattern:'^[a-df-z]$'},
    polynomial:list(25,scalar),matrix,operation:{enum:['add','subtract','multiply','det','inv','transpose']},other:matrix,a:productMatrix,b:productMatrix,
    from:units,to:{...units,sameGroupAs:'from',groups:unitGroups},value:number,complex:tuple(operand,operand),operator:{enum:['+','-','*','/']}
  },'expression','derivative','polynomial','matrix operation','a b','from to value','complex operator') },
  geometry:{ construction:{uniqueIds:true,parents:'prior objects of the required type',linkedPoint:'freePoint'},
    exclusiveInputs:geometryModes, forbidden:mathModes.flat(), ...alternatives({
    objects:list(80,construction),points:list(3,list(2,{...number,minimum:0,maximum:100},2),3),
    radius:{...number,minimum:1,maximum:100},linkedPlot
  },'objects','points','radius') },
  citation:{exclusiveInputs:[['doi'],['bibtex'],['csl']], ...alternatives({
    doi:citationSchemas.doi,bibtex:citationSchemas.bibtex,csl:citationSchemas.csl
  },'doi','bibtex','csl')},
  text:{exclusiveInputs:[['tei'],['rows']], ...alternatives({tei:{...text,maxLength:30000},rows:list(80,reading)},'tei','rows')},
  structure:{exclusiveInputs:[['pdb'],['cif'],['atoms']], ...alternatives({
    pdb:text,cif:text,atoms:list(1500,atom)
  },'pdb','cif','atoms')},
  sequence:shape({rows:{...list(24,shape({name:{...text,maxLength:24,pattern:'^[^\\r\\n]+$'},sequence:{...text,maxLength:3000,pattern:'^[A-Z*-]+$'}})),alignedFields:['sequence']}}),
  reaction:shape({reactants:list(5,substance),products:list(5,substance),conditions:{type:'string',maxLength:80},reversible:{type:'boolean'}},['reactants','products'])
};
