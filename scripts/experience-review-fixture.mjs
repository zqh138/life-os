// Deterministic QA ONLY, never installed in the user's records or labelled as a real model output.
export function reviewFixture(sources) {
  const source = sources.find(s => s.personal) ?? sources[0]
  const block = (title, detail) => ({title,detail,aboutUser:!!source.personal,citations:[{sourceId:source.id,quote:source.text.slice(0,100)}]})
  return {
    summary:'本次复盘基于用户记录与选定资料，结论待验证。先核对具体情境，再安排一次小尝试。',
    materials:['已纳入用户记录；资料人物不作为用户能力证据。'],
    findings:[block('先区分观察与解释','记录中的困难只代表本次情境，不能据此判断长期能力。')],
    questions:['当时具体有哪些信息没有记录下来？'],nextSteps:[],warnings:['QA ONLY：确定性接口联调数据，不是真实模型质量评测。'],
    review:{facts:[block('原文记录了这次练习或沟通','这是用户自述，尚未独立验证。')],causes:[block('可能的原因：缺少分段核对','可通过一次有记录的小尝试验证，不作因果定论。')],alternatives:[block('也可能受当时情境影响','先补充时间、材料难度或协作条件，避免单一解释。')],changes:[],suggestions:[{...block('用一次小尝试核对问题','先做一个最小步骤，保留结果再判断是否有效。'),steps:['选取一个具体问题，写下当前观察。','分步核对并记录实际结果。','对比预期与实际，再决定是否继续。'],minutes:20,successCriteria:'留下原始观察、核对过程和至少一条实际结果。',reviewDay:'2026-10-13'}]},
  }
}
