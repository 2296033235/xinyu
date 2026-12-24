import pptxgen from 'pptxgenjs'
export async function slides(doc) {
  const deck = new pptxgen()
  deck.layout = 'LAYOUT_WIDE'
  deck.author = '心屿内容工坊'
  deck.title = doc.title
  const texts = [
    [doc.job + ' · 岗位微课', doc.title],
    ['从这件事开始', doc.scene],
    ['可以试试', doc.body],
    ['想一想', doc.question + '\n\nA   ' + doc.good + '\nB   ' + doc.bad],
    ['回看选择', doc.feedback],
    ['一起练习', doc.exercise],
    ['带领小组', doc.group],
    ['照顾自己', doc.tip + '\n\n' + doc.resource],
    ['邀请同事', doc.poster],
    ['讲师稿', doc.script],
  ]
  let index = 0
  for (const [title, text] of texts) {
    for (let pos = 0; pos < text.length; pos += 250) {
      const slide = deck.addSlide()
      slide.background = { color: index === 0 ? '145A51' : 'F2F7F4' }
      const titleColor = index === 0 ? 'C4E9CE' : '17695E'
      const opts = { fontFace: 'Microsoft YaHei', margin: 0, breakLine: false }
      slide.addText('心屿     /     ' + title + (pos ? '（续）' : ''), {
        ...opts,
        x: 1,
        y: 0.7,
        w: 11,
        h: 0.6,
        fontSize: 21,
        color: titleColor,
        bold: true,
      })
      slide.addText(text.slice(pos, pos + 250), {
        ...opts,
        x: 1,
        y: 1.7,
        w: 11.4,
        h: 4.7,
        fontSize: index === 0 ? 40 : 22,
        fit: 'shrink',
        color: index === 0 ? 'FFFFFF' : '202E30',
        valign: 'middle',
        paraSpaceAfter: 12,
      })
      slide.addText(String(++index).padStart(2, '0'), {
        ...opts,
        x: 11.7,
        y: 6.7,
        w: 0.8,
        h: 0.4,
        color: titleColor,
        fontSize: 13,
      })
      slide.addNotes(doc.script)
    }
  }
  return await deck.write({ outputType: 'base64', compression: true })
}
