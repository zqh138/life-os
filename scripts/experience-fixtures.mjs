// Synthetic, clearly labelled QA documents. Never seed the user's database.
import { createCanvas } from '@napi-rs/canvas'
import { zipSync, strToU8 } from 'fflate'
import { writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

export function pdf(pages, jpeg) {
  const objects = []
  const count = pages.length
  const fontId = 3 + count * 2
  const imageId = fontId + 1
  objects.push(Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'))
  objects.push(Buffer.from(`<< /Type /Pages /Count ${count} /Kids [${pages.map((_, i) => `${3+i*2} 0 R`).join(' ')}] >>`))
  pages.forEach((lines, i) => {
    objects.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> ${jpeg ? `/XObject << /Im1 ${imageId} 0 R >>` : ''} >> /Contents ${4+i*2} 0 R >>`))
    const content = Buffer.from(jpeg ? 'q 500 0 0 500 45 220 cm /Im1 Do Q' : `BT /F1 14 Tf 50 780 Td ${lines.map((line,j) => `${j ? '0 -32 Td ' : ''}(${line.replace(/[()\\]/g,'\\$&')}) Tj`).join('\n')} ET`)
    objects.push(Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`),content,Buffer.from('\nendstream')]))
  })
  objects.push(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'))
  if (jpeg) objects.push(Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 600 /Height 600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),jpeg,Buffer.from('\nendstream')]))
  const parts = [Buffer.from('%PDF-1.4\n')]; const offsets = [0]; let offset = parts[0].length
  objects.forEach((object,i) => { offsets.push(offset);const part=Buffer.concat([Buffer.from(`${i+1} 0 obj\n`),object,Buffer.from('\nendobj\n')]);parts.push(part);offset+=part.length })
  parts.push(Buffer.from(`xref\n0 ${objects.length+1}\n0000000000 65535 f \n${offsets.slice(1).map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF`))
  return Buffer.concat(parts)
}
export function documents(root, withHeic = true) {
  const canvas = createCanvas(600,600); const ctx = canvas.getContext('2d')
  ctx.fillStyle='#fff';ctx.fillRect(0,0,600,600);ctx.fillStyle='#24223b';ctx.font='26px sans-serif'
  ctx.fillText('QA ONLY - Listening notes',40,100);ctx.fillText('Long sentences need practice.',40,150)
  const png = canvas.toBuffer('image/png'); const jpg = canvas.toBuffer('image/jpeg')
  const wav=Buffer.alloc(44+16000*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40)
  const docx=zipSync({'[Content_Types].xml':strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),'_rels/.rels':strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),'word/document.xml':strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>QA ONLY: I practiced listening today.</w:t></w:r></w:p></w:body></w:document>')})
  const result = {
    '练习.pdf':pdf([['Section A - QA only','First listening practice.'],['Section B - QA only','Reference character, not the user.','He has trouble understanding long sentences.'],['Section C - QA only','Review questions and exercises.'],['Section D - QA only','Check the original source before drawing conclusions.']]),
    '扫描.pdf':pdf([[]],jpg), '笔记.png':png, '笔记.jpg':jpg, '笔记.docx':Buffer.from(docx), '笔记.txt':Buffer.from('QA ONLY：今天练了两段听力，长句后半段经常漏听。'), '笔记.md':Buffer.from('# QA ONLY\n今天练了两段听力。'), '复盘.wav':wav,
  }
  if (withHeic) {
    const input=join(root,'qa-conversion.png');const output=join(root,'qa-conversion.heic');writeFileSync(input,png)
    execFileSync('sips',['-s','format','heic',input,'--out',output],{timeout:10_000,stdio:'ignore'})
    result['笔记.heic']=readFileSync(output)
  }
  return result
}
export function mockReport(sources) {
  const own=sources.find(s=>s.personal) ?? sources[0]
  return {summary:'本次材料记录了听力练习与复盘；以下均为待核实推测。',materials:['练习材料与个人描述'],findings:[{title:'长句后半段可能需要分段练习。',detail:'个人描述提到长句后半段漏听，建议用一次小练习核实，而不是据此判断能力。',aboutUser:!!own.personal,citations:[{sourceId:own.id,quote:own.text.slice(0,100)}]}],questions:['第二遍听时是否仍漏听？'],nextSteps:['先选一句长句，分段听写后再合起来。'],warnings:[]}
}
