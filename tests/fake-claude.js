'use strict'
// 검사용 가짜 AI 서버. Claude·OpenAI·Gemini의 주소와 형식을 흉내 내고, brain(state)이 정한 답을 돌려준다.
const http = require('node:http')
function fakeClaude(brain) {
  const requests = []
  return new Promise(ok => {
    const server = http.createServer((req, res) => {
      let body = ''
      req.on('data', d => { body += d }).on('end', async () => {
        const send = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)) }
        const url = req.url.split('?')[0], gemini = url.startsWith('/v1beta/')
        const key = req.headers['x-goog-api-key'] || req.headers['x-api-key'] || String(req.headers.authorization || '').replace('Bearer ', '')
        if (key !== 'test-key') return gemini ? send(400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid.' } }) : send(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid key' } })
        if (url === '/v1/models') return send(200, { data: ['gpt-6', 'gpt-6.3-astra', 'gpt-6-audio', 'text-embedding-9', 'whisper-1'].map(id => ({ id })) })
        if (url === '/v1beta/models') return send(200, { models: ['gemini-3.8-flash', 'gemini-4-carbon', 'gemini-4-image', 'gemini-embedding-2'].map(n => ({ name: 'models/' + n, supportedGenerationMethods: ['generateContent'] })) })
        if (url.startsWith('/v1/models/')) return send(200, { type: 'model', id: decodeURIComponent(url.split('/')[3]), display_name: 'x', created_at: '2026-01-01T00:00:00Z' })
        const request = JSON.parse(body)
        const input = gemini ? request.contents[0].parts[0].text : request.input || request.messages[0].content
        requests.push({ url, body, request, input, headers: req.headers })
        const { raw, code, ...answer } = await brain(JSON.parse(input), requests.length)
        if (code) return send(code, raw || { error: { message: 'x' } })
        const text = JSON.stringify({ n: -1, value: '', explain: '', title: '', ...answer })
        if (gemini) return send(200, { candidates: [{ content: { parts: [{ text: '생각', thought: true }, { text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 60, thoughtsTokenCount: 40 }, ...raw })
        if (url === '/v1/responses') return send(200, { status: 'completed', output: [{ type: 'reasoning', summary: [] }, { type: 'message', content: [{ type: 'output_text', text }] }], usage: { input_tokens: 1000, output_tokens: 100 }, ...raw })
        send(200, { id: 'msg_1', type: 'message', role: 'assistant', model: request.model, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 100 }, content: [{ type: 'text', text }], ...raw })
      })
    }).listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}`, requests, close: () => { server.closeAllConnections(); server.close() } }))
  })
}
module.exports = { fakeClaude }
