import { declare, json } from '../descriptor.js';

export default declare('clay-timeline', 'Dated events and periods', json('title events'),
    function () { return import('../../answer-timeline.js'); }, { bindings: ['cases'], limits: { events: 100 } });
