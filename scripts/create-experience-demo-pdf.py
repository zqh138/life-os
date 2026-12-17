"""Synthetic demo, not a user's learning record. Generate a real text PDF."""
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor

root = Path(__file__).resolve().parent.parent / "output" / "experience-demo-2026-10-10"
root.mkdir(parents=True, exist_ok=True)
pdfmetrics.registerFont(TTFont("DemoCN", "/System/Library/Fonts/Supplemental/Arial Unicode.ttf"))
c = canvas.Canvas(str(root / "听力训练复盘.pdf"), pagesize=(595, 842))
c.setTitle("演示样例：四级听力训练复盘")
c.setAuthor("Life OS - synthetic demonstration")
purple, ink, grey = "#675fd3", "#202130", "#737489"

def text(x, y, value, size=12, color=ink):
    c.setFillColor(HexColor(color)); c.setFont("DemoCN", size); c.drawString(x, y, value)

def box(x, y, w, h, fill="#f2f0fc"):
    c.setFillColor(HexColor(fill)); c.roundRect(x, y, w, h, 10, fill=1, stroke=0)

def base(page, label):
    c.setFillColor(HexColor("#ffffff")); c.rect(0, 0, 595, 842, fill=1, stroke=0)
    text(42, 800, "LIFE OS  /  EXPERIENCE LAB", 11, purple)
    text(430, 800, "DEMO  |  01", 11, purple)
    c.setStrokeColor(HexColor("#e9e7f1")); c.line(42, 782, 553, 782)
    text(42, 27, "演示材料 · 合成数据，不是用户经历或官方试题", 9, grey)
    text(445, 27, f"{label}   {page} / 3", 9, grey)

base(1, "训练复盘")
text(42, 747, "把漏听，变成可训练的线索", 25)
text(42, 717, "四级听力专项 / 长句理解 / 2026.10.10", 11, grey)
for x, number, label in [(42, "72", "分钟训练"), (216, "16", "句长句样本"), (390, "+37", "百分点改善")]:
    box(x, 607, 163, 86); text(x+16, 647, number, 30, purple); text(x+16, 625, label, 11, grey)
text(42, 569, "01  同一组句子的复听对照", 16)
text(42, 543, "分段复听后，后半句正确率从 38% 提升到 75%。", 12)
box(42, 353, 511, 170, "#faf9fe")
for y, label, value, fill in [(465, "整句首听", 38, "#b6b0e8"), (405, "分段复听", 75, purple)]:
    text(62, y+1, label, 12, grey)
    box(165, y-10, 310, 24, "#eae8f4")
    box(165, y-10, 310*value/100, 24, fill)
    text(493, y+1, f"{value}%", 13, purple)
text(62, 367, "样本：16 句 / 同句复测 / 非独立能力测评", 10, grey)
text(42, 313, "02  错误并不是平均分布的", 16)
for y, label, info in [(281, "转折后的信息", "6 次漏听集中在 but / although 后。"), (246, "连续追赶前半句", "回想上一句时，容易错过下一个事实。"), (211, "复听时变清楚", "本次改善可能来自策略，也可能来自熟悉度。")]:
    text(42, y, label, 12, purple); text(185, y, info, 11)
box(42, 75, 511, 100)
text(59, 147, "复盘结论：先核实策略，再增加训练量", 14, purple)
text(59, 119, "下次用 5 句未练过的长句，先整听、再分段、最后换句复测。", 11)
text(59, 94, "能否迁移到新句子，才是下一步需要确认的证据。", 11, grey)
c.showPage()

base(2, "原句拆解")
text(42, 747, "一句长句，拆成三个落点", 25)
text(42, 715, "原创练习句，不引用官方真题；用于证据定位与阅读演示。", 11, grey)
box(42, 576, 511, 109)
text(60, 656, "Although the speaker sounded confident,", 15, purple)
text(60, 629, "she changed her plan after checking the timetable.", 15)
text(60, 600, "虽然说话者听起来很自信，她核对时间表后改变了计划。", 11, grey)
for y, num, label, value in [(524, "1", "让步背景", "Although the speaker sounded confident"), (434, "2", "真正动作", "she changed her plan"), (344, "3", "原因与时间线索", "after checking the timetable")]:
    box(42, y-49, 511, 70, "#faf9fe"); text(60, y-4, num, 23, purple)
    text(100, y, label, 13); text(100, y-23, value, 12, grey)
text(42, 250, "容易误判的地方", 16)
text(42, 218, "听到 confident 就提前认定“计划不会改变”，会漏掉后半句。", 11)
text(42, 190, "真正需要记录的是 changed her plan，而不是前面的情绪线索。", 11)
box(42, 78, 511, 75)
text(60, 125, "下一次不要边听边追赶前半句。", 14, purple)
text(60, 100, "先标记转折或让步词，再抓主句动作；没听清处留空，第二遍核对。", 11)
c.showPage()

base(3, "下一步验证")
text(42, 747, "让下一次练习回答一个问题", 25)
text(42, 715, "问题：分段策略能迁移到未练过的新句子吗？", 12, purple)
for i, (title, detail) in enumerate([
    ("先做基线 / 5 分钟", "选 5 句陌生长句，首听只记录主句动作与后半句信息。"),
    ("使用策略 / 10 分钟", "按意群停顿复听，标记转折词、人物动作与原因。"),
    ("换句复测 / 5 分钟", "换另外 5 句，同样记录首听正确率，不重复旧句答案。"),
    ("留下可验证的记录 / 2 分钟", "保存句子、首听答案、复听答案与不确定处，避免只写感受。"),
]):
    y=654-i*109; box(42, y-67, 511, 89, "#faf9fe")
    text(60, y-4, f"0{i+1}", 24, purple); text(111, y, title, 14)
    text(111, y-27, detail, 10)
box(42, 82, 511, 88)
text(60, 140, "不要把单次提升，解释成稳定能力变化。", 14, purple)
text(60, 115, "这些步骤是样例中的示范建议，没有自动写入行动池或修改计划。", 11)
text(60, 94, "实际用户需要使用自己的练习材料，并自行核对识别与分析。", 10, grey)
c.save()
print(root / "听力训练复盘.pdf")
