'use strict'
// Word 문서(.docx)를 묶는 데 필요한 만큼만 구현한 ZIP 쓰기.
const zlib = require('node:zlib')
const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

function zip(files) {
  const parts = [], central = []
  let offset = 0
  for (const [name, content] of files) {
    const data = Buffer.from(content), packed = /\.png$/.test(name) ? data : zlib.deflateRawSync(data)
    const title = Buffer.from(name)
    const head = Buffer.alloc(26)
    head.writeUInt16LE(20, 0); head.writeUInt16LE(0x0800, 2); head.writeUInt16LE(packed === data ? 0 : 8, 4)
    head.writeUInt16LE(0, 6); head.writeUInt16LE(0x21, 8)
    head.writeUInt32LE(crc32(data), 10); head.writeUInt32LE(packed.length, 14); head.writeUInt32LE(data.length, 18); head.writeUInt16LE(title.length, 22)
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), head, title, packed)
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(offset, 10)
    central.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), head, tail, title)
    offset += 30 + title.length + packed.length
  }
  const list = Buffer.concat(central), end = Buffer.alloc(22)
  end.write('PK\x05\x06', 'latin1')
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, list, end])
}
module.exports = { zip }
