import { declare, json } from '../descriptor.js';

export default declare('clay-timeline', 'Dated events and periods', json('title events'),
    function () { return import('../../answer-timeline.js'); }, { selection: 'event', bindings: ['cases'], limits: { events: 100 } });
