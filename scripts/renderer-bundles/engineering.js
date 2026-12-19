module.exports = function (bundle) {
  bundle('astronomy', "export { Body, GeoVector, EquatorFromVector, Rotation_EQJ_GAL, RotateVector, SphereFromVector, VectorFromSphere, Spherical } from 'astronomy-engine';", 'astronomy-engine');
  bundle('projection', "export { default } from 'proj4';", 'Proj4js');
};
