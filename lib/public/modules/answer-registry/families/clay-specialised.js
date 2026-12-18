import { declare, json, audioCharacters } from '../descriptor.js';

export default declare('clay-specialised', 'Code differences, JSON, price charts, board games, music and audio',
    json('kind', 'diff json candles pgn sgf midi tab musicxml audio'),
    function () { return import('../../specialised-index.js'); },
    { jobs: {
      diff: async function (input) { return (await import('../../specialised-diff-data.js')).compute(input); },
      spectrum: { characters: audioCharacters, run: async function (input) { return (await import('../../specialised-spectrum-data.js')).compute(input); } }
    }, selection: 'candle', bindings: ['cases','candles.period'], reference: 'specialised',
      limits: { linesPerSide:500, jsonNodes:1000, jsonDepth:16, candles:500, gameLines:5,
        chessMoves:300, goMoves:500, notes:384, samples:48000, audioCharacters:audioCharacters, musicXmlCharacters:24000 } });
