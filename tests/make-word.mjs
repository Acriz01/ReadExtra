// A Word file made on the spot, with what Chinese documents use most.
import { writeFileSync } from 'node:fs'
import { zip } from './make-epub.mjs'

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml"'
export const r = (text, pr = '') => `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`
export const p = (inner, pr = '') => `<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ''}${/^</.test(inner) ? inner : r(inner)}</w:p>`
const style = (id, name, pr = '', based = 'a') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${id === 'a' ? '' : `<w:basedOn w:val="${based}"/>`}<w:pPr>${pr}</w:pPr></w:style>`
const lvl = (i, format, text) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:pPr><w:ind w:left="${480 * (i + 1)}" w:hanging="480"/></w:pPr></w:lvl>`
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC', 'base64')
const list = (id, level) => `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`
const cell = (text, pr = '') => `<w:tc>${pr ? `<w:tcPr>${pr}</w:tcPr>` : ''}${p(text)}</w:tc>`

export const BODY = [
    p('測試文件', '<w:pStyle w:val="T"/>'),
    p('<w:bookmarkStart w:id="1" w:name="start"/>' + r('緒論'), '<w:pStyle w:val="1"/>'),
    p(r('第一段有') + r('粗體', '<w:b/>') + r('、') + r('大字', '<w:sz w:val="36"/>') + r('和') + '<w:r><w:ruby><w:rt><w:r><w:t>ㄓㄨˋ</w:t></w:r></w:rt><w:rubyBase><w:r><w:t>注</w:t></w:r></w:rubyBase></w:ruby></w:r>' + r('音。') + '<w:r><w:footnoteReference w:id="2"/></w:r>' + r('看不見', '<w:vanish/>') + '<w:del><w:r><w:delText>刪掉的</w:delText></w:r></w:del>', '<w:ind w:firstLineChars="200" w:firstLine="480"/>'),
    p('研究背景', list(1, 0)), p('現況', list(1, 1)), p('問題', list(1, 1)), p('研究方法', list(1, 0)), p('資料', list(1, 1)), p('點', list(2, 0)),
    p('置中', '<w:jc w:val="center"/>'),
    '<w:p><m:oMathPara><m:oMath><m:r><m:t>x=</m:t></m:r><m:f><m:num><m:r><m:t>-b±</m:t></m:r><m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e><m:sSup><m:e><m:r><m:t>b</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup><m:r><m:t>-4ac</m:t></m:r></m:e></m:rad></m:num><m:den><m:r><m:t>2a</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara></w:p>',
    p('圖表', '<w:pStyle w:val="1"/>'),
    '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="1905000" cy="1905000"/><a:graphic><a:graphicData><pic:pic xmlns:pic="p"><pic:blipFill><a:blip r:embed="rId9"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>',
    `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single"/></w:tblBorders></w:tblPr><w:tr>${cell('甲乙', '<w:gridSpan w:val="2"/><w:shd w:fill="1F3864"/>')}</w:tr><w:tr>${cell('丙', '<w:vMerge w:val="restart"/>')}${cell('丁')}</w:tr><w:tr>${cell('', '<w:vMerge/>').replace('<w:r><w:t xml:space="preserve"></w:t></w:r>', '')}${cell('戊')}</w:tr></w:tbl>`,
    '<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:txbx><w:txbxContent>' + p('框裡的字') + '</w:txbxContent></wps:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict><v:textbox><w:txbxContent>' + p('框裡的字') + '</w:txbxContent></v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>',
    p('<w:hyperlink w:anchor="start">' + r('回到緒論') + '</w:hyperlink><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> HYPERLINK "https://example.org/a" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>' + r('網站') + '<w:r><w:fldChar w:fldCharType="end"/></w:r>' + r('。')),
    p('小節', '<w:pStyle w:val="2"/>'), p('結尾。'),
]
export const makeWord = (path, body = BODY, { vertical } = {}) => writeFileSync(path, zip([
    ['[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>'],
    ['docProps/core.xml', '<?xml version="1.0"?><cp:coreProperties xmlns:cp="c" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>舊範本</dc:title><dc:creator>林小明</dc:creator></cp:coreProperties>'],
    ['word/_rels/document.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[['styles', 'styles.xml'], ['numbering', 'numbering.xml'], ['footnotes', 'footnotes.xml']].map(([kind, target], i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${kind}" Target="${target}"/>`).join('')}<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>`],
    ['word/styles.xml', `<?xml version="1.0"?><w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>${style('a', 'Normal').replace('<w:style ', '<w:style w:default="1" ')}${style('1', 'heading 1', '<w:outlineLvl w:val="0"/>')}${style('2', 'heading 2', '<w:outlineLvl w:val="1"/>')}${style('T', 'Title')}${style('C', 'toc 1')}${style('L', 'List Paragraph', '<w:ind w:firstLineChars="200" w:leftChars="200" w:left="480"/>')}</w:styles>`],
    ['word/numbering.xml', `<?xml version="1.0"?><w:numbering ${NS}><w:abstractNum w:abstractNumId="0">${lvl(0, 'taiwaneseCountingThousand', '%1、')}${lvl(1, 'taiwaneseCountingThousand', '(%2)')}</w:abstractNum><w:abstractNum w:abstractNumId="1">${lvl(0, 'bullet', '\uf06c').replace('</w:lvl>', '<w:rPr><w:rFonts w:ascii="Wingdings"/></w:rPr></w:lvl>')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`],
    ['word/footnotes.xml', `<?xml version="1.0"?><w:footnotes ${NS}><w:footnote w:type="separator" w:id="0"><w:p/></w:footnote><w:footnote w:id="2">${p('註腳的內容')}</w:footnote></w:footnotes>`],
    ['word/media/image1.png', PNG],
    ['word/document.xml', `<?xml version="1.0"?><w:document ${NS}><w:body>${body.join('')}<w:sectPr>${vertical ? '<w:textDirection w:val="tbRl"/>' : ''}</w:sectPr></w:body></w:document>`],
]))
