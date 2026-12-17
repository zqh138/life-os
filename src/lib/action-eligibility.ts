/** 单一可开始规则供页面和服务端推荐共同使用。缺失的依赖不能当成已完成。 */
export function energyBand(score: number): '低' | '中' | '高' { return score <= 2 ? '低' : score >= 4 ? '高' : '中' }

/** 自动推荐不抢跑未来排程；未排程与逾期待办仍可推荐，手动提前执行不受此规则限制。 */
export function dueForRecommendation(slots: {day: string}[] | undefined, day: string): boolean {
  return !slots?.length || slots.some(slot => slot.day <= day)
}

export function canStartAction(
  action:{status:string;projectId?:number|null;dependsOnIds?:number[]},
  actions:{id?:number;status:string}[],
  projects:{id?:number;status:string}[],
):boolean {
  if (action.status!=='todo') return false
  if (action.projectId!=null && !projects.some((p)=>p.id===action.projectId && p.status==='active')) return false
  return (action.dependsOnIds ?? []).every((id)=>actions.some((a)=>a.id===id && a.status==='done'))
}
