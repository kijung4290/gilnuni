'use strict'
// 고쳐 쓸 수 있는 Word 문서로 만든다. 번호는 자동 번호라 단계를 지우면 다시 매겨진다.
const { zip } = require('./zip')
const { crop } = require('../viewer/layout')
const { sectionTitle, day } = require('./html')

const esc = s => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const run = text => String(text ?? '').split('\n').map((t, i) => `<w:r>${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`).join('')
const para = (style, inner, extra = '') => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${inner}</w:p>`
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const main = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pack = 'http://schemas.openxmlformats.org/package/2006'
const MM = 36000

function picture(step, n) {
  const c = crop(step)
  const natural = c.w / (96 * step.scale) * 914400
  const k = Math.min(natural, 160 * MM, 92 * MM * c.w / c.h) / c.w
  const cx = Math.round(c.w * k), cy = Math.round(c.h * k)
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="그림 ${n}" descr="${esc(step.text)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="img${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:ln w="6350"><a:solidFill><a:srgbClr val="CFD8E3"/></a:solidFill></a:ln></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
}

const style = (id, name, ppr, rpr, based = 'Normal') => `<w:style w:type="paragraph"${id === 'Normal' ? ' w:default="1"' : ''} w:styleId="${id}"><w:name w:val="${name}"/>${id === 'Normal' ? '' : `<w:basedOn w:val="${based}"/>`}<w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`
const styles = `${xml}<w:styles xmlns:w="${main}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="맑은 고딕" w:hAnsi="맑은 고딕" w:eastAsia="맑은 고딕"/><w:color w:val="1C2B3D"/><w:sz w:val="22"/><w:lang w:val="ko-KR" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault></w:docDefaults>
${style('Normal', 'Normal', '<w:spacing w:after="80" w:line="300" w:lineRule="auto"/>', '')}
${style('Title', 'Title', '<w:spacing w:before="120" w:after="60"/>', '<w:b/><w:sz w:val="48"/>')}
${style('Meta', 'Meta', '<w:spacing w:after="240"/>', '<w:color w:val="5A6A7D"/><w:sz w:val="19"/>')}
${style('Heading1', 'heading 1', '<w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="12" w:space="4" w:color="1C2B3D"/></w:pBdr><w:spacing w:before="360" w:after="160"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="32"/>')}
${style('Step', 'Step', '<w:keepNext/><w:spacing w:before="240" w:after="80"/>', '<w:b/><w:sz w:val="24"/>')}
${style('Note', 'Note', '<w:keepNext/><w:shd w:val="clear" w:color="auto" w:fill="FDF4E7"/><w:spacing w:after="80"/><w:ind w:left="454"/>', '<w:color w:val="8A4B10"/><w:sz w:val="20"/>')}
${style('Shot', 'Shot', '<w:spacing w:after="120" w:line="240" w:lineRule="auto"/><w:ind w:left="454"/>', '')}</w:styles>`

// images: 단계 id → { bytes } (표시까지 그려진 PNG)
function buildDocx(manual, images) {
  const sections = manual.sections.filter(s => s.steps.length)
  const pictures = []
  const body = sections.map((s, i) => para('Heading1', run(sectionTitle(s, i)), i ? '<w:pageBreakBefore/>' : '') + s.steps.map(p => {
    pictures.push(images[p.id].bytes)
    return para('Step', run(p.text), `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${i + 1}"/></w:numPr>`) +
      (p.note ? para('Note', run(p.note)) : '') + para('Shot', picture(p, pictures.length))
  }).join('')).join('')
  const document = `${xml}<w:document xmlns:w="${main}" xmlns:r="${office}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${para('Title', run(manual.title || '사용 매뉴얼'))}${para('Meta', run([manual.app, day(manual.updatedAt)].filter(Boolean).join(' · ')))}${manual.intro ? para('Normal', run(manual.intro)) : ''}${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1021" w:right="1021" w:bottom="1021" w:left="1021" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`
  const numbering = `${xml}<w:numbering xmlns:w="${main}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="454" w:hanging="454"/></w:pPr></w:lvl></w:abstractNum>${sections.map((_, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`
  const rel = (id, type, target) => `<Relationship Id="${id}" Type="${office}/${type}" Target="${target}"/>`
  return zip([
    ['[Content_Types].xml', `${xml}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`],
    ['_rels/.rels', `${xml}<Relationships xmlns="${pack}/relationships">${rel('r1', 'officeDocument', 'word/document.xml')}</Relationships>`],
    ['word/document.xml', document], ['word/styles.xml', styles], ['word/numbering.xml', numbering],
    ['word/_rels/document.xml.rels', `${xml}<Relationships xmlns="${pack}/relationships">${rel('s1', 'styles', 'styles.xml')}${rel('n1', 'numbering', 'numbering.xml')}${pictures.map((_, i) => rel(`img${i + 1}`, 'image', `media/${i + 1}.png`)).join('')}</Relationships>`],
    ...pictures.map((bytes, i) => [`word/media/${i + 1}.png`, bytes])
  ])
}
module.exports = { buildDocx }
