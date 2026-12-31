'use strict'
// 검사용 가짜 Claude 서버. 받은 요청을 모아 두고, brain(state)이 정한 답을 돌려준다.
const http = require('node:http')
function fakeClaude(brain) {
  const requests = []
  return new Promise(ok => {
    const server = http.createServer((req, res) => {
      let body = ''
      req.on('data', d => { body += d }).on('end', async () => {
        const send = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)) }
        const key = req.headers['x-api-key'] || String(req.headers.authorization || '').replace('Bearer ', '')
        if (key !== 'test-key') return send(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid key' } })
        if (req.url.startsWith('/v1/models/')) return send(200, { type: 'model', id: decodeURIComponent(req.url.split('/')[3].split('?')[0]), display_name: 'x', created_at: '2026-01-01T00:00:00Z' })
        const request = JSON.parse(body)
        requests.push({ body, request, headers: req.headers })
        const answer = await brain(JSON.parse(request.messages[0].content), requests.length)
        send(200, { id: 'msg_1', type: 'message', role: 'assistant', model: request.model, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 100 }, content: [{ type: 'text', text: JSON.stringify({ n: -1, value: '', explain: '', title: '', ...answer }) }], ...answer.raw })
      })
    }).listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}`, requests, close: () => { server.closeAllConnections(); server.close() } }))
  })
}
module.exports = { fakeClaude }
