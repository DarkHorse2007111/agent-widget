// Agent 额度小组件（iPhone · Scriptable）
// 读取电脑（Mac 或 Windows）同步到 iCloud 云盘的 agent-usage.json，画成苹果电量风格的圆环
// 用法见 README 的「iPhone 小组件」一节：在 Scriptable 里新建脚本，粘贴本文件全部内容 → 主屏幕添加 Scriptable 小组件 → 选这个脚本

let data = {}
try {
  // 优先读文件书签 AgentWidget（iCloud 云盘/AgentWidget）
  const lm = FileManager.local()
  let path = null
  try { path = lm.joinPath(lm.bookmarkedPath("AgentWidget"), "agent-usage.json") } catch (e) {}
  let fm = lm
  if (!path || !lm.fileExists(path)) {
    fm = FileManager.iCloud()
    path = fm.joinPath(fm.documentsDirectory(), "agent-usage.json")
  }
  if (fm.fileExists(path)) {
    try { await fm.downloadFileFromiCloud(path) } catch (e) {}
    data = JSON.parse(fm.readString(path) || "{}") || {}
  }
} catch (e) {}
if (!data) data = {}

// 小组件在后台可能读不到书签文件夹：在 App 里运行、读到数据时，顺手存一份到 Scriptable 自己的 iCloud 文件夹，
// 小组件读不到书签时就读这份（电脑端如果能看到 Scriptable 文件夹，也会直接往这里写最新数据）
try {
  if (!config.runsInWidget && Object.keys(data).length > 0) {
    const cf = FileManager.iCloud()
    cf.writeString(cf.joinPath(cf.documentsDirectory(), "agent-usage.json"), JSON.stringify(data))
  }
} catch (e) {}

const CLAY = new Color("#D97757")
const BLUE = new Color("#4C8DF6")
const GREEN = new Color("#30D158")
const SILVER = new Color("#DCE0EA")   // Codex（ChatGPT）用浅银灰
const RED = new Color("#FF453A")
const now = Date.now() / 1000

function num(v) {
  if (v === null || v === undefined) return null
  const n = Number(v)
  return isNaN(n) ? null : n
}

function countdown(t) {
  if (t == null) return ""
  const s = Math.floor(t - now)
  if (0 >= s) return "已重置"
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  if (h >= 24) return `${Math.floor(h / 24)}天${h % 24}时后`
  if (h > 0) return `${h}时${m}分后`
  return `${m}分后`
}

function claude(key) {
  const w = (data.claude || {})[key]
  if (!w) return { pct: null, reset: null }
  const reset = num(w.resets_at)
  const used = num(w.used_percentage)
  if (used == null) return { pct: null, reset }
  return { pct: reset != null && now > reset ? 100 : Math.max(0, 100 - used), reset }
}

// Codex：格式同 Claude；免费账号可能只有一个窗口，没有的窗口返回 null（不显示）
function codex(key) {
  const w = (data.codex || {})[key]
  if (!w || num(w.used_percentage) == null) return null
  const reset = num(w.resets_at)
  return { pct: reset != null && now > reset ? 100 : Math.max(0, 100 - num(w.used_percentage)), reset }
}

function gemini(match) {
  const g = data.gemini || {}
  const q = g.quota || {}
  const updated = num(g.updated) || 0
  const keys = Object.keys(q).sort()
  const hit = (k, needGemini) => {
    const l = k.toLowerCase()
    return (!needGemini || l.includes("gemini")) && match.some(m => l.includes(m))
  }
  const k = keys.find(k => hit(k, true)) || keys.find(k => hit(k, false))
  if (!k) return { pct: null, reset: null }
  const b = q[k]
  let pct = num(b.remaining_fraction)
  pct = pct == null ? null : pct * 100
  let reset = null
  if (num(b.reset_epoch) != null) {
    reset = num(b.reset_epoch)
  } else if (typeof b.reset_time === "string") {
    const d = Date.parse(b.reset_time)
    if (!isNaN(d)) reset = d / 1000
  } else if (num(b.reset_in_seconds) != null) {
    reset = updated + num(b.reset_in_seconds)
  }
  if (reset != null && now > reset) reset = null   // 过期的重置时间不显示，比例照用
  return { pct, reset }
}

// 画圆环（Scriptable 没有圆弧 API，用折线拼出来，两端补圆头）
function ringImage(pct, color, track) {
  const S = 120, lw = 12, r = (S - lw) / 2 - 1, c = S / 2
  const ctx = new DrawContext()
  ctx.size = new Size(S, S)
  ctx.opaque = false
  ctx.respectScreenScale = true
  const arc = (to, col) => {
    const pts = []
    const n = Math.max(2, Math.ceil(to * 160))
    for (let i = 0; n >= i; i++) {
      const a = -Math.PI / 2 + 2 * Math.PI * (to * i / n)
      pts.push(new Point(c + r * Math.cos(a), c + r * Math.sin(a)))
    }
    const p = new Path()
    p.addLines(pts)
    ctx.addPath(p)
    ctx.setStrokeColor(col)
    ctx.setLineWidth(lw)
    ctx.strokePath()
  }
  arc(1, new Color("#ffffff", track == null ? 0.13 : track))
  if (pct != null && pct > 0) {
    const f = Math.min(1, pct / 100)
    const col = 20 >= pct ? RED : color
    arc(f, col)
    ctx.setFillColor(col)
    for (const t of [0, f]) {
      const a = -Math.PI / 2 + 2 * Math.PI * t
      ctx.fillEllipse(new Rect(c + r * Math.cos(a) - lw / 2, c + r * Math.sin(a) - lw / 2, lw, lw))
    }
  }
  return ctx.getImage()
}

const charging = Device.isCharging()
const c5 = claude("five_hour"), c7 = claude("seven_day")
const g5 = gemini(["5h", "five"]), gw = gemini(["week", "7d"])
// 每一家的显示信息。has = 有没有数据；没数据的家默认不显示
const CODE = "chevron.left.forwardslash.chevron.right"
const x5 = codex("five_hour"), xw = codex("weekly")
const NONE = { pct: null, reset: null }
const PROVIDERS = {
  claude: { name: "Claude", short: "Cl", color: CLAY, sym: "asterisk",
            say: "今天上班辛苦了，要不要泡一下脚？", inline: "✳ 上班辛苦了，泡个脚？",
            has: c5.pct != null || c7.pct != null, rings: [["5h", c5], ["7天", c7]] },
  gemini: { name: "Gemini", short: "Ge", color: BLUE, sym: "sparkle",
            say: "恭迎神临", inline: "✦ 恭迎神临",
            has: g5.pct != null || gw.pct != null, rings: [["5h", g5], ["周", gw]] },
  codex:  { name: "Codex", short: "Cx", color: SILVER, sym: CODE,
            say: "代码交给我", inline: "◈ 代码交给我",
            has: !!(x5 || xw),
            // 免费账号可能只有一个窗口，只显示有的那个
            rings: (x5 || xw) ? [["5h", x5], ["周", xw]].filter(r => r[1]) : [["5h", NONE], ["周", NONE]] },
}
const ALL = ["claude", "gemini", "codex"]

// 想自己选显示哪几家：长按小组件 → 编辑小组件 → Parameter，填名字，用空格或逗号隔开，按填的顺序显示。
// 例如 “iphone claude codex” 或只填 “codex”。不填就自动：哪家有数据显示哪家，再加上 iPhone 电量。
const param = String((typeof args !== "undefined" && args.widgetParameter) || "").toLowerCase()
const want = param.split(/[^a-z]+/).filter(Boolean)
let order = want.filter(k => PROVIDERS[k])
let showPhone = want.includes("iphone")
if (!order.length && !showPhone) {
  showPhone = true
  order = ALL.filter(k => PROVIDERS[k].has)
  if (!order.length) order = ALL   // 一家数据都没有（刚装好）：全部显示“—”，让人知道支持哪几家
}

// 按家分组：组名只写一次（彩色），每个圆环下面只写窗口（5h / 7天 / 周）
const groups = []
if (showPhone) groups.push({ name: "iPhone", color: GREEN, rings: [{ label: charging ? "充电中" : "电量", sym: charging ? "bolt.fill" : "iphone", pct: Device.batteryLevel() * 100, reset: null }] })
order.forEach(k => {
  const pv = PROVIDERS[k]
  groups.push({ name: pv.name, color: pv.color, rings: pv.rings.map(r => ({ label: r[0], sym: pv.sym, pct: r[1].pct, reset: r[1].reset })) })
})
// 底部欢迎语和锁屏文字行：只说显示出来的那几家
const TALK = ["gemini", "claude", "codex"].filter(k => order.includes(k))
// 中号小组件宽度有限：超过 5 个圆环时整体缩小，倒计时去掉“后”字
const total = groups.reduce((n, g) => n + g.rings.length, 0)
const many = total > 5
const COL_W = many ? 41 : 58, RING = many ? 36 : 48, ICON = many ? 14 : 18, GAP = many ? 5 : 10

function centeredText(parent, text, font, color) {
  const s = parent.addStack()
  s.addSpacer()
  const t = s.addText(text)
  t.font = font
  t.textColor = color
  t.lineLimit = 1
  t.minimumScaleFactor = 0.7
  s.addSpacer()
}

const w = new ListWidget()
w.backgroundColor = new Color("#1C1C1E")
w.setPadding(12, 6, 12, 6)
w.refreshAfterDate = new Date(Date.now() + 10 * 60 * 1000)

const row = w.addStack()
row.layoutHorizontally()
row.topAlignContent()
row.addSpacer()

groups.forEach((g, gi) => {
  if (gi > 0) row.addSpacer(GAP)
  const n = g.rings.length
  const gs = row.addStack()
  gs.layoutVertically()

  // 组名（彩色，跨这一组的所有圆环居中）
  const head = gs.addStack()
  head.size = new Size(n * COL_W + (n - 1) * 2, 0)
  head.addSpacer()
  const ht = head.addText(g.name)
  ht.font = Font.semiboldSystemFont(10)
  ht.textColor = g.color
  ht.lineLimit = 1
  ht.minimumScaleFactor = 0.6
  head.addSpacer()
  gs.addSpacer(5)

  const rr = gs.addStack()
  rr.layoutHorizontally()
  g.rings.forEach((it, i) => {
    if (i > 0) rr.addSpacer(2)
    const col = rr.addStack()
    col.layoutVertically()
    col.size = new Size(COL_W, 0)
    col.centerAlignContent()   // 竖排时让圆环水平居中，不用左右空白撑（之前圆环右边会被裁掉）

    const ring = col.addStack()
    ring.size = new Size(RING, RING)
    ring.backgroundImage = ringImage(it.pct, g.color)
    ring.centerAlignContent()
    ring.addSpacer()
    const sf = SFSymbol.named(it.sym) || SFSymbol.named("circle")
    sf.applyMediumWeight()
    const img = ring.addImage(sf.image)
    img.imageSize = new Size(ICON, ICON)
    img.tintColor = Color.white()
    ring.addSpacer()

    col.addSpacer(4)
    const cd = countdown(it.reset)
    centeredText(col, it.pct == null ? "—" : `${Math.round(it.pct)}%`, Font.semiboldRoundedSystemFont(many ? 12 : 13), Color.white())
    centeredText(col, it.label, Font.mediumSystemFont(9), new Color("#ffffff", 0.62))
    centeredText(col, (many ? cd.replace("后", "") : cd) || " ", Font.systemFont(8), new Color("#ffffff", 0.42))
  })
})
row.addSpacer()

// 底部一行：两个 AI 各说一句；还没收到 Mac 的数据时显示同步提示
const hasData = Object.keys(data.claude || {}).length + Object.keys(data.gemini || {}).length + Object.keys(data.codex || {}).length > 0
w.addSpacer(6)
const talk = w.addStack()
talk.layoutHorizontally()
talk.centerAlignContent()
talk.addSpacer()
if (hasData) {
  const say = (who, text, color) => {
    const t = talk.addText(`${who}：${text}`)
    t.font = Font.mediumSystemFont(9)
    t.textColor = color
    t.lineLimit = 1
    t.minimumScaleFactor = 0.6
  }
  TALK.forEach((k, i) => {
    if (i > 0) talk.addSpacer(10)
    say(PROVIDERS[k].name, PROVIDERS[k].say, PROVIDERS[k].color)
  })
} else {
  const t = talk.addText("等待电脑同步…")
  t.font = Font.systemFont(9)
  t.textColor = new Color("#ffffff", 0.35)
}
talk.addSpacer()

// ===== 锁屏小组件（黑白显示，空间小）：长方形放前 4 个额度，圆形放第一个，顺序同上 =====
function pctText(p) { return p == null ? "—" : `${Math.round(p)}%` }

function miniRing(parent, pct, sym, size) {
  const st = parent.addStack()
  st.size = new Size(size, size)
  st.backgroundImage = ringImage(pct, Color.white())
  st.centerAlignContent()
  st.addSpacer()
  const sf = SFSymbol.named(sym)
  const im = st.addImage(sf.image)
  im.imageSize = new Size(size * 0.36, size * 0.36)
  im.tintColor = Color.white()
  st.addSpacer()
}

function accessoryWidget(fam) {
  const lw = new ListWidget()
  lw.refreshAfterDate = new Date(Date.now() + 10 * 60 * 1000)
  if (fam === "accessoryInline") {
    const lines = TALK.map(k => PROVIDERS[k].inline)
    lw.addText(lines.length ? lines[new Date().getHours() % lines.length] : "")
    return lw
  }
  if (fam === "accessoryCircular") {
    // 圆形：排在第一的那家的第一个额度
    const first = order.length ? PROVIDERS[order[0]].rings[0][1] : NONE
    try { lw.addAccessoryWidgetBackground = true } catch (e) {}
    const st = lw.addStack()
    st.size = new Size(56, 56)
    st.backgroundImage = ringImage(first.pct, Color.white())
    st.centerAlignContent()
    st.addSpacer()
    const t = st.addText(first.pct == null ? "—" : `${Math.round(first.pct)}`)
    t.font = Font.semiboldRoundedSystemFont(16)
    t.textColor = Color.white()
    st.addSpacer()
    return lw
  }
  // 长方形：四个圆环，数字在环里，名字在环下
  const items = []
  order.forEach(k => PROVIDERS[k].rings.forEach(r => items.push([r[1].pct, PROVIDERS[k].short, r[0]])))
  items.splice(4)
  const r = lw.addStack()
  r.layoutHorizontally()
  r.centerAlignContent()
  items.forEach((it, i) => {
    if (i > 0) r.addSpacer()
    const col = r.addStack()
    col.layoutVertically()
    col.centerAlignContent()
    const ring = col.addStack()
    ring.size = new Size(36, 36)
    ring.backgroundImage = ringImage(it[0], Color.white(), 0.3)
    ring.centerAlignContent()
    ring.addSpacer()
    const t = ring.addText(it[0] == null ? "—" : String(Math.round(it[0])))
    t.font = Font.boldRoundedSystemFont(12)
    t.textColor = Color.white()
    t.lineLimit = 1
    t.minimumScaleFactor = 0.7
    ring.addSpacer()
    col.addSpacer(2)
    const lb = col.addStack()
    lb.size = new Size(40, 0)
    lb.centerAlignContent()
    lb.addSpacer()
    const l = lb.addText(it[1] + " " + it[2])
    l.font = Font.semiboldRoundedSystemFont(10)
    l.textColor = Color.white()
    l.lineLimit = 1
    l.minimumScaleFactor = 0.7
    lb.addSpacer()
  })
  return lw
}

const fam = config.widgetFamily || ""
const isAccessory = fam.indexOf("accessory") === 0

if (config.runsInWidget) {
  Script.setWidget(isAccessory ? accessoryWidget(fam) : w)
} else {
  await w.presentMedium()
}
Script.complete()
