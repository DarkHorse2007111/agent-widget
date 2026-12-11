// Agent 额度小组件（iPhone · Scriptable）
// 数据来源：电脑（Mac 或 Windows）同步到 iCloud 云盘的 agent-usage.json；也可以开启“手机直连”，不靠电脑直接查 Codex / Claude
// 画成苹果电量风格的圆环
// 用法见 README 的「iPhone 小组件」一节：在 Scriptable 里新建脚本，粘贴本文件全部内容 → 主屏幕添加 Scriptable 小组件 → 选这个脚本

// ===================== 欢迎语（想改就改引号里的字） =====================
// medium：中号小组件底部那一行，每家一句，只显示出现在小组件里的那几家
// lock  ：锁屏日期那一行，几句每小时轮换一次（锁屏地方小，尽量短）
// 不想要哪句，把引号里清空就行，比如  medium: ""
// 注意：引号要用英文的 " "，每行末尾的逗号不要删
const GREETINGS = {
  claude: { medium: "今天上班辛苦了，要不要泡一下脚？", lock: "✳ 上班辛苦了，泡个脚？" },
  gemini: { medium: "恭迎神临", lock: "✦ 恭迎神临" },
  codex:  { medium: "代码交给我", lock: "◈ 代码交给我" },
}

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

// ===================== 手机直连（不靠电脑） =====================
// Codex ：在 App 里登录一次 ChatGPT，网页的访问令牌会存进这台手机的钥匙串（只在本机，不发到别处），
//         小组件在后台用它直接查额度。令牌大约 10 天过期，过期后打开 Scriptable 运行一次本脚本就会续上。
// Claude：claude.ai 的登录凭证网页脚本读不到，所以只在 App 里运行本脚本时，通过已登录的网页查一次，存下来给小组件用。
// Gemini：数据在电脑上开着的 Antigravity 里，手机拿不到，只能靠电脑同步。
// 电脑同步的数据和手机自己查到的数据，哪份更新就用哪份。
const KEY_TOKEN = "agentwidget.codex.token"
const KEY_ACCOUNT = "agentwidget.codex.account"
const KEY_CLAUDE_ON = "agentwidget.claude.on"
const phoneFM = FileManager.iCloud()
const phonePath = phoneFM.joinPath(phoneFM.documentsDirectory(), "agent-usage-phone.json")

function loadPhone() {
  try {
    if (phoneFM.fileExists(phonePath)) return JSON.parse(phoneFM.readString(phonePath)) || {}
  } catch (e) {}
  return {}
}
function savePhone(p) {
  try { phoneFM.writeString(phonePath, JSON.stringify(p)) } catch (e) {}
}

// 读 JWT 里的过期时间（只看有效期，不显示令牌本身）
function tokenExpiry(token) {
  try {
    let b = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")
    while (b.length % 4) b += "="
    const p = JSON.parse(Data.fromBase64String(b).toRawString())
    return p.exp || null
  } catch (e) { return null }
}

// Codex 返回 → 和电脑版一样的格式：按窗口长度归类，一天以内算 5 小时，更长的算每周
function codexWindows(d) {
  const out = {}
  const rl = (d && d.rate_limit) || {}
  for (const k of ["primary_window", "secondary_window"]) {
    const w = rl[k]
    if (!w || num(w.used_percent) == null) continue
    const secs = num(w.limit_window_seconds) || 0
    let reset = num(w.reset_at)
    if (reset == null && num(w.reset_after_seconds) != null) reset = Date.now() / 1000 + num(w.reset_after_seconds)
    if (reset != null && reset > 1e12) reset = reset / 1000
    out[secs && 86400 >= secs ? "five_hour" : "weekly"] = { used_percentage: num(w.used_percent), resets_at: reset }
  }
  return out
}

// Claude 返回 → 和电脑版一样的格式
function claudeWindows(d) {
  const out = {}
  for (const k of ["five_hour", "seven_day"]) {
    const w = d && d[k]
    if (!w || num(w.utilization) == null) continue
    const t = w.resets_at ? Date.parse(w.resets_at) : NaN
    out[k] = { used_percentage: num(w.utilization), resets_at: isNaN(t) ? null : t / 1000 }
  }
  return out
}

// 在已登录的网页里执行的查询代码：结果写进 window.__agentResult，脚本每半秒读一次
const CLAUDE_JS = `
(function () {
  window.__agentResult = null
  const done = function (s) { window.__agentResult = s }
  ;(async function () {
    try {
      const r = await fetch('/api/organizations', { credentials: 'include' })
      if (r.status !== 200) { done(JSON.stringify({ err: '没有登录 Claude（' + r.status + '）' })); return }
      const orgs = await r.json()
      for (const o of orgs) {
        const u = await fetch('/api/organizations/' + o.uuid + '/usage', { credentials: 'include' })
        if (u.status === 200) { done(JSON.stringify({ ok: true, usage: await u.json() })); return }
      }
      done(JSON.stringify({ err: '没有找到额度（需要 Pro / Max 订阅）' }))
    } catch (e) { done(JSON.stringify({ err: String(e) })) }
  })()
  return 'started'
})()
`

const CODEX_JS = `
(function () {
  window.__agentResult = null
  const done = function (s) { window.__agentResult = s }
  ;(async function () {
    try {
      const s = await fetch('/api/auth/session', { credentials: 'include' })
      const sj = await s.json()
      if (!sj || !sj.accessToken) { done(JSON.stringify({ err: '没有登录 ChatGPT' })); return }
      const h = { Authorization: 'Bearer ' + sj.accessToken, Accept: 'application/json' }
      if (sj.account && sj.account.id) h['ChatGPT-Account-Id'] = sj.account.id
      const u = await fetch('/backend-api/wham/usage', { headers: h, credentials: 'include' })
      if (u.status !== 200) { done(JSON.stringify({ err: '额度接口 ' + u.status })); return }
      const d = await u.json()
      done(JSON.stringify({ ok: true, plan: d.plan_type, rate_limit: d.rate_limit, token: sj.accessToken, account: (sj.account && sj.account.id) || '' }))
    } catch (e) { done(JSON.stringify({ err: String(e) })) }
  })()
  return 'started'
})()
`

async function webQuery(url, js) {
  const wv = new WebView()
  try {
    await wv.loadURL(url)
    await wv.evaluateJavaScript(js, false)
    for (let i = 0; 30 > i; i++) {   // 最多等 15 秒
      await new Promise(function (r) { Timer.schedule(500, false, r) })
      const out = await wv.evaluateJavaScript("window.__agentResult || ''", false)
      if (out) return JSON.parse(out)
    }
    return { err: "等了 15 秒没有结果" }
  } catch (e) {
    return { err: "网页打不开：" + e }
  }
}

// 不开网页，用钥匙串里的令牌直接查 Codex（小组件在后台用这个）
async function codexDirect() {
  if (!Keychain.contains(KEY_TOKEN)) return null
  const token = Keychain.get(KEY_TOKEN)
  const exp = tokenExpiry(token)
  if (exp && Date.now() / 1000 > exp) return { expired: true }
  const r = new Request("https://chatgpt.com/backend-api/wham/usage")
  r.timeoutInterval = 10
  r.headers = { Authorization: "Bearer " + token, Accept: "application/json", "User-Agent": "codex-cli" }
  const acc = Keychain.contains(KEY_ACCOUNT) ? Keychain.get(KEY_ACCOUNT) : ""
  if (acc) r.headers["ChatGPT-Account-Id"] = acc
  try {
    const d = await r.loadJSON()
    const code = r.response ? r.response.statusCode : 0
    if (code === 401) return { expired: true }
    if (code !== 200) return { err: "直连 " + code }
    const w = codexWindows(d)
    return Object.keys(w).length ? { ok: true, plan: d.plan_type, windows: w } : { err: "返回里没有额度" }
  } catch (e) { return { err: String(e) } }
}

async function refreshCodexWeb(phone) {
  const x = await webQuery("https://chatgpt.com/", CODEX_JS)
  if (x && x.token) {
    Keychain.set(KEY_TOKEN, x.token)
    Keychain.set(KEY_ACCOUNT, x.account || "")
    delete x.token
  }
  if (x && x.ok) {
    const w = codexWindows(x)
    if (Object.keys(w).length) phone.codex = Object.assign({ updated: Date.now() / 1000, source: "phone", plan: x.plan }, w)
  }
  return x
}

async function refreshClaudeWeb(phone) {
  const c = await webQuery("https://claude.ai/", CLAUDE_JS)
  if (c && c.ok) {
    const w = claudeWindows(c.usage)
    if (Object.keys(w).length) phone.claude = Object.assign({ updated: Date.now() / 1000, source: "phone" }, w)
  }
  return c
}

async function showLogin(url) {
  const wv = new WebView()
  await wv.loadURL(url)
  await wv.present(true)   // 全屏打开，登录完点左上角关掉
}

async function tell(title, msg) {
  const a = new Alert()
  a.title = title
  a.message = msg
  a.addAction("好")
  await a.present()
}

let phone = loadPhone()
let phoneNotice = ""
if (config.runsInWidget) {
  // 小组件在后台：只能用令牌直连 Codex（Claude 的网页登录在小组件里拿不到）
  const r = await codexDirect()
  if (r && r.ok) {
    phone.codex = Object.assign({ updated: Date.now() / 1000, source: "phone", plan: r.plan }, r.windows)
    savePhone(phone)
  } else if (r && r.expired) {
    phoneNotice = "Codex 登录过期了：打开 Scriptable 运行一次 AgentUsage 就会续上"
  }
} else {
  // 在 App 里运行：先选要做什么
  const codexOn = Keychain.contains(KEY_TOKEN)
  const claudeOn = Keychain.contains(KEY_CLAUDE_ON)
  const a = new Alert()
  a.title = "Agent 额度小组件"
  a.message = "手机直连（不靠电脑）：Codex " + (codexOn ? "已开启" : "未开启") + "，Claude " + (claudeOn ? "已开启" : "未开启")
  a.addAction("刷新并预览")
  a.addAction("开启 Codex 手机直连（登录 ChatGPT）")
  a.addAction("开启 Claude 手机直连（登录 Claude）")
  if (codexOn || claudeOn) a.addDestructiveAction("关闭手机直连")
  a.addCancelAction("只预览")
  const choice = await a.presentSheet()

  if (choice === 1) await showLogin("https://chatgpt.com/auth/login")
  if (choice === 2) await showLogin("https://claude.ai/login")
  if (choice === 3) {
    if (Keychain.contains(KEY_TOKEN)) Keychain.remove(KEY_TOKEN)
    if (Keychain.contains(KEY_ACCOUNT)) Keychain.remove(KEY_ACCOUNT)
    if (Keychain.contains(KEY_CLAUDE_ON)) Keychain.remove(KEY_CLAUDE_ON)
    phone = {}
    savePhone(phone)
    await tell("已关闭手机直连", "已删除本机钥匙串里的 Codex 令牌和手机查到的数据。以后只显示电脑同步的数据。")
  }
  if (choice === 0 || choice === 1 || choice === 2) {
    if (codexOn || choice === 1) {
      const x = await refreshCodexWeb(phone)
      if (choice === 1) {
        if (x && x.ok) {
          const exp = tokenExpiry(Keychain.get(KEY_TOKEN))
          await tell("Codex 手机直连已开启", "小组件会在后台自己刷新 Codex。" + (exp ? "\n登录大约在 " + new Date(exp * 1000).toLocaleString() + " 过期，到时候打开一次 Scriptable 运行 AgentUsage 就会续上。" : ""))
        } else {
          await tell("没有开启成功", ((x && x.err) || "未知原因") + "\n请用邮箱登录 ChatGPT 后再试一次。")
        }
      }
    }
    if (claudeOn || choice === 2) {
      const c = await refreshClaudeWeb(phone)
      if (choice === 2) {
        if (c && c.ok) {
          Keychain.set(KEY_CLAUDE_ON, "1")
          await tell("Claude 手机直连已开启", "Claude 只在打开 Scriptable 运行 AgentUsage 时刷新，小组件显示最近一次的结果。")
        } else {
          await tell("没有开启成功", ((c && c.err) || "未知原因") + "\n请用邮箱登录 Claude 后再试一次。")
        }
      }
    }
    savePhone(phone)
  }
}

// 合并：电脑同步的数据和手机查到的数据，哪份更新用哪份
for (const k of ["claude", "codex"]) {
  const p = phone[k], c = data[k]
  if (p && Object.keys(p).length && (!c || !Object.keys(c).length || (num(p.updated) || 0) > (num(c.updated) || 0))) data[k] = p
}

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
            say: GREETINGS.claude.medium, inline: GREETINGS.claude.lock,
            has: c5.pct != null || c7.pct != null, rings: [["5h", c5], ["7天", c7]] },
  gemini: { name: "Gemini", short: "Ge", color: BLUE, sym: "sparkle",
            say: GREETINGS.gemini.medium, inline: GREETINGS.gemini.lock,
            has: g5.pct != null || gw.pct != null, rings: [["5h", g5], ["周", gw]] },
  codex:  { name: "Codex", short: "Cx", color: SILVER, sym: CODE,
            say: GREETINGS.codex.medium, inline: GREETINGS.codex.lock,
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
// 按小组件实际宽度算圆环大小：小号不被裁，中号不挤在中间
const isSmall = (config.widgetFamily || "") === "small"
if (isSmall) {
  // 小号最多放 3 个圆环，多的按顺序省掉（想看全部用中号）
  let left = 3
  groups.forEach(g => { g.rings = g.rings.slice(0, Math.max(0, left)); left -= g.rings.length })
  for (let i = groups.length - 1; i >= 0; i--) if (!groups[i].rings.length) groups.splice(i, 1)
}
const total = groups.reduce((n, g) => n + g.rings.length, 0)
// 各尺寸屏幕上小组件的宽度（单位是点），宁可偏小一点，保证不裁边
const SW = Device.screenSize().width
const WIDGET_W = SW >= 414 ? (isSmall ? 169 : 360)
  : SW >= 390 ? (isSmall ? 158 : 338)
  : SW >= 375 ? (isSmall ? 155 : 329)
  : (isSmall ? 141 : 292)
const PAD = 6
const INNER = 2                                   // 同一家两个圆环之间
const innerGaps = groups.reduce((n, g) => n + Math.max(0, g.rings.length - 1) * INNER, 0)
const MIN_GAP = isSmall ? 4 : 6                    // 不同家之间至少留多少
const avail = WIDGET_W - PAD * 2 - innerGaps - MIN_GAP * Math.max(0, groups.length - 1)
const COL_W = Math.max(30, Math.min(70, Math.floor(avail / Math.max(1, total))))
const RING = Math.max(28, Math.min(52, COL_W - 8))
const ICON = Math.round(RING * 0.38)
// 剩下的宽度平均分到两边和各家之间，让整排铺开
const spare = avail - COL_W * total
const GAP = MIN_GAP + Math.max(0, Math.floor(spare / (groups.length + 1)))
const many = 50 > COL_W   // 列窄时倒计时去掉“后”字、字号小一点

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
w.setPadding(12, PAD, 12, PAD)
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
if (phoneNotice) {
  const t = talk.addText(phoneNotice)
  t.font = Font.mediumSystemFont(9)
  t.textColor = RED
  t.lineLimit = 1
  t.minimumScaleFactor = 0.6
} else if (hasData) {
  const say = (who, text, color) => {
    const t = talk.addText(`${who}：${text}`)
    t.font = Font.mediumSystemFont(9)
    t.textColor = color
    t.lineLimit = 1
    t.minimumScaleFactor = 0.6
  }
  TALK.filter(k => PROVIDERS[k].say).forEach((k, i) => {
    if (i > 0) talk.addSpacer(10)
    say(PROVIDERS[k].name, PROVIDERS[k].say, PROVIDERS[k].color)
  })
} else {
  const t = talk.addText("还没有数据：等电脑同步，或在 App 里开启手机直连")
  t.lineLimit = 1
  t.minimumScaleFactor = 0.6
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
    const lines = TALK.map(k => PROVIDERS[k].inline).filter(t => t)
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
