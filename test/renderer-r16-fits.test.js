var test = require('node:test');
var assert = require('node:assert/strict');

test('FITS scales once after combining the exact offset and product', async function () {
  var decode = (await import('../lib/public/modules/engineering-fits-data.js')).decode;
  async function read(pixel, scale, zero, floating) {
    var data = Buffer.alloc(5760);
    var cards = {SIMPLE:'T',BITPIX:floating ? -64 : 32,NAXIS:2,NAXIS1:1,NAXIS2:1,BSCALE:scale,BZERO:zero};
    data.write(Object.keys(cards).map(function (key) {
      return (key.padEnd(8) + '= ' + cards[key]).padEnd(80);
    }).join('') + 'END'.padEnd(80));
    if (floating) data.writeDoubleBE(pixel,2880);
    else data.writeInt32BE(pixel,2880);
    return (await decode(data.toString('base64'))).pixels[0];
  }
  assert.equal(await read(100000001,100000001,'-10000000200000000'),1);
  assert.equal(await read(100000001,100000001,'-10000000200000001'),0);
  assert.equal(await read(3,'1D-1','-0.3'),0);
  assert.equal(await read(0.5,'2.00000000000000002','-1',true),1e-17);
  assert.equal(await read(0.125,4,1,true),1.5);
  await assert.rejects(read(2,'1E308',0));
});
