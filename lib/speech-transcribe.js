// Recorded audio adapters. No provider response body (which may contain private data) is logged.
function providerError(status) {
  var error = new Error(status === 401 || status === 403 ? 'The provider rejected your API key. Check its permissions in Voice input settings.' :
    status === 429 ? 'The provider limit was reached. Check your quota or try again later.' : 'The transcription provider could not complete the request. Please try again.');
  error.status = 502;
  return error;
}
async function transcribe(model, key, audio, language, signal, fetcher) {
  if (typeof key !== 'string' || !key || /[^\x20-\x7e]/.test(key)) {
    var invalid = new Error('The saved transcription API key contains invalid characters. Copy the full key again in API connections.');
    invalid.status = 400;
    throw invalid;
  }
  fetcher = fetcher || fetch;
  var languageCode = (language || 'en-US').split('-')[0];
  async function requestJson(url, options) {
    var response;
    try {
      response = await fetcher(url, Object.assign({}, options, { signal: signal }));
    } catch (error) {
      if (signal && signal.aborted) throw error;
      var unavailable = new Error('Clay Studio could not connect to the transcription provider from the server. Check the server’s internet connection and try again.');
      unavailable.status = 502;
      throw unavailable;
    }
    if (!response.ok) throw providerError(response.status);
    try {
      return await response.json();
    } catch (error) {
      if (signal && signal.aborted) throw error;
      var incomplete = new Error('Clay Studio could not read the full response from the transcription provider. Please try again.');
      incomplete.status = 502;
      throw incomplete;
    }
  }
  function form() { var data = new FormData(); data.append('file', new Blob([audio], { type: 'audio/wav' }), 'voice.wav'); return data; }
  if (model.provider === 'openai' || model.provider === 'groq') {
    var data = form(); data.append('model', model.model); data.append(model.model === 'gpt-transcribe' ? 'languages[]' : 'language', languageCode);
    var endpoint = model.provider === 'openai' ? 'https://api.openai.com/v1/audio/transcriptions' : 'https://api.groq.com/openai/v1/audio/transcriptions';
    var response = await requestJson(endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: data });
    return response.text;
  }
  if (model.provider === 'elevenlabs') {
    var data = form(); data.append('model_id', model.model); data.append('language_code', languageCode);
    data.append('tag_audio_events', 'false'); data.append('diarize', 'false');
    var response = await requestJson('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': key }, body: data });
    return response.text;
  }
  if (model.provider === 'deepgram') {
    var url = 'https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&language=' + encodeURIComponent(languageCode);
    var response = await requestJson(url, { method: 'POST', headers: { Authorization: 'Token ' + key, 'Content-Type': 'audio/wav' }, body: audio });
    return response.results.channels[0].alternatives[0].transcript;
  }
  if (model.provider !== 'soniox') throw new Error('Unsupported speech provider');
  var base = 'https://api.soniox.com/v1';
  var headers = { Authorization: 'Bearer ' + key };
  var fileId; var transcriptionId;
  try {
    var uploaded = await requestJson(base + '/files', { method: 'POST', headers: headers, body: form() });
    fileId = uploaded.id;
    var created = await requestJson(base + '/transcriptions', { method: 'POST', headers: Object.assign({}, headers, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ model: model.model, file_id: fileId, language_hints: [languageCode] }) });
    transcriptionId = created.id;
    for (;;) {
      var state = await requestJson(base + '/transcriptions/' + encodeURIComponent(transcriptionId), { headers: headers });
      if (state.status === 'error') throw providerError(502);
      if (state.status === 'completed') break;
      await require('timers/promises').setTimeout(750, undefined, { signal: signal });
    }
    var transcript = await requestJson(base + '/transcriptions/' + encodeURIComponent(transcriptionId) + '/transcript', { headers: headers });
    return transcript.text;
  } finally {
    // Cleanup uses its own bounded signal, including when the user cancels the transcription.
    var paths = [];
    if (transcriptionId) paths.push('/transcriptions/' + encodeURIComponent(transcriptionId));
    if (fileId) paths.push('/files/' + encodeURIComponent(fileId));
    await Promise.allSettled(paths.map(function (path) {
      return fetcher(base + path, { method: 'DELETE', headers: headers, signal: AbortSignal.timeout(5000) });
    }));
  }
}
module.exports = { transcribe: transcribe, providerError: providerError };
