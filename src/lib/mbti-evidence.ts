export interface SourceEvidence {kind:'principle'|'decision';id:number;quote:string;reason:string;title:string}
interface Source {id?:number;title?:string;question?:string;lifecycleStatus?:string;note?:string|null;reason?:string;triggerText?:string;actionText?:string;boundaryText?:string;evidenceText?:string;successCriteria?:string;conclusion?:string;pros?:{text:string;weight:number}[];cons?:{text:string;weight:number}[];hypothesis?:string;expectedResult?:string;actualResult?:string;processReview?:string;outcomeFactors?:string}
interface Report {id?:number;mbtiType:string;note?:string;createdAt:number}
function content(s:Source):string[] {
  return [s.title,s.question,s.note,s.reason,s.triggerText,s.actionText,s.boundaryText,s.evidenceText,s.successCriteria,s.hypothesis,s.expectedResult,s.actualResult,s.processReview,s.outcomeFactors,...(s.pros ?? []).map((p)=>p.text),...(s.cons ?? []).map((p)=>p.text)].filter((v):v is string=>typeof v==='string' && Boolean(v))
}
export function mbtiSources(principles:Source[],decisions:Source[]) {
  return {principles:principles.filter((p)=>p.lifecycleStatus==='formal').slice(0,40),decisions:decisions.slice(0,30)}
}
/** 精确内容指纹（不是人格评分）：同条记录的编辑也会让旧快照失效。 */
export function mbtiSourceFingerprint(principles:Source[],decisions:Source[],report?:Report):string {
  const sources=mbtiSources(principles,decisions)
  return JSON.stringify({principles:sources.principles.map((p)=>({id:p.id,status:p.lifecycleStatus,content:content(p)})),decisions:sources.decisions.map((d)=>({id:d.id,conclusion:d.conclusion,pros:d.pros,cons:d.cons,content:content(d)})),report:report ? {id:report.id,mbtiType:report.mbtiType,note:report.note,createdAt:report.createdAt}:null})
}
export function normalizeSourceEvidence(raw:unknown,principles:Source[],decisions:Source[]):SourceEvidence[] {
  if (!Array.isArray(raw)) throw new Error('AI 未提供可追溯的证据，请重试')
  const sources=mbtiSources(principles,decisions)
  const seen=new Set<string>()
  const result:SourceEvidence[]=[]
  for (const item of raw.slice(0,6)) {
    if (!item || typeof item!=='object') throw new Error('AI 证据格式无效')
    const o=item as Record<string,unknown>
    if (o.kind!=='principle' && o.kind!=='decision') throw new Error('AI 证据类型无效')
    const source=(o.kind==='principle' ? sources.principles:sources.decisions).find((s)=>s.id===o.id)
    const quote=typeof o.quote==='string' ? o.quote.trim():''
    const reason=typeof o.reason==='string' ? o.reason.trim().slice(0,220):''
    if (!source || quote.length<2 || quote.length>240 || !content(source).some((s)=>s.includes(quote)) || !reason) throw new Error('AI 引用不存在或原文对不上，已阻止保存，请重试')
    const key=`${o.kind}:${source.id}`
    if (!seen.has(key)) {seen.add(key);result.push({kind:o.kind,id:source.id!,quote,reason,title:source.title || source.question || ''})}
  }
  if (!result.some((e)=>e.kind==='principle') || !result.some((e)=>e.kind==='decision')) throw new Error('分析需同时引用正式原则和决策记录，已阻止保存')
  return result
}
