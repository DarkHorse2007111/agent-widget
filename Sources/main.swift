import SwiftUI
import AppKit
import Combine
import IOKit.ps

// 数据目录：采集脚本把 Claude / Gemini 额度写到这里
let dataDir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".agent-widget")

struct Ring: Identifiable {
    let id: String
    let label: String
    let symbol: String
    let pct: Double?      // 剩余百分比，nil = 还没有数据
    let color: Color
    let sub: String       // 重置倒计时 / 充电状态
}

let clay = Color(red: 0.85, green: 0.47, blue: 0.34)     // Claude 陶土橙
let geminiBlue = Color(red: 0.30, green: 0.55, blue: 0.96)
let codexSilver = Color(red: 0.86, green: 0.88, blue: 0.92)  // ChatGPT 黑白配色，用浅银灰
let codeSymbol = "chevron.left.forwardslash.chevron.right"
let appleGreen = Color(red: 0.19, green: 0.82, blue: 0.35)
let lowRed = Color(red: 1.0, green: 0.27, blue: 0.23)

final class WidgetModel: ObservableObject {
    @Published var rings: [Ring] = []
    private var timer: Timer?

    private var fetchTimer: Timer?
    private var fetching = false

    init() {
        reload()
        timer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in self?.reload() }
        // 每分钟主动查一次额度（fetcher.py 自己会控制各接口的查询频率）
        runFetcher()
        fetchTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in self?.runFetcher() }
    }

    func runFetcher(force: Bool = false) {
        let script = dataDir.appendingPathComponent("fetcher.py").path
        guard !fetching, FileManager.default.fileExists(atPath: script) else { return }
        fetching = true
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let p = Process()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
            p.arguments = force ? [script, "--force"] : [script]
            p.standardOutput = FileHandle.nullDevice
            p.standardError = FileHandle.nullDevice
            try? p.run()
            p.waitUntilExit()
            DispatchQueue.main.async {
                self?.fetching = false
                self?.reload()
            }
        }
    }

    private func readJSON(_ name: String) -> [String: Any]? {
        guard let d = try? Data(contentsOf: dataDir.appendingPathComponent(name)),
              let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return nil }
        return o
    }

    private func battery() -> (Double?, Bool) {
        guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
              let list = IOPSCopyPowerSourcesList(info)?.takeRetainedValue() as? [CFTypeRef] else { return (nil, false) }
        for ps in list {
            if let d = IOPSGetPowerSourceDescription(info, ps)?.takeUnretainedValue() as? [String: Any],
               let cur = d[kIOPSCurrentCapacityKey] as? Int,
               let mx = d[kIOPSMaxCapacityKey] as? Int, mx > 0 {
                let onAC = (d[kIOPSPowerSourceStateKey] as? String) == kIOPSACPowerValue
                return (Double(cur) * 100 / Double(mx), onAC)
            }
        }
        return (nil, false)
    }

    private func countdown(_ t: Double?) -> String {
        guard let t else { return "" }
        let s = Int(t - Date().timeIntervalSince1970)
        if s <= 0 { return "已重置" }
        let h = s / 3600, m = (s % 3600) / 60
        if h >= 24 { return "\(h / 24)天\(h % 24)时后" }
        if h > 0 { return "\(h)时\(m)分后" }
        return "\(m)分后"
    }

    private func num(_ v: Any?) -> Double? {
        if let d = v as? Double { return d }
        if let i = v as? Int { return Double(i) }
        if let s = v as? String { return Double(s) }
        return nil
    }

    private func parseDate(_ s: String) -> Double? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: s) { return d.timeIntervalSince1970 }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: s)?.timeIntervalSince1970
    }

    // Claude：used_percentage + resets_at（Unix 秒）
    private func claudeRing(_ key: String, label: String) -> Ring {
        let w = (readJSON("claude.json")?[key]) as? [String: Any]
        let reset = num(w?["resets_at"])
        var pct: Double? = nil
        if let used = num(w?["used_percentage"]) {
            pct = (reset ?? .infinity) < Date().timeIntervalSince1970 ? 100 : max(0, 100 - used)
        }
        return Ring(id: "c-\(key)", label: label, symbol: "asterisk", pct: pct, color: clay, sub: countdown(reset))
    }

    // Gemini（Antigravity CLI）：quota 按桶 ID 存 remaining_fraction / reset_time / reset_in_seconds
    private func geminiRing(match: [String], label: String, id: String) -> Ring {
        let g = readJSON("gemini.json")
        let updated = num(g?["updated"]) ?? 0
        let quota = (g?["quota"] as? [String: Any]) ?? [:]
        let keys = quota.keys.sorted()
        let pick = keys.first { k in let l = k.lowercased(); return l.contains("gemini") && match.contains { l.contains($0) } }
            ?? keys.first { k in let l = k.lowercased(); return match.contains { l.contains($0) } }
        var pct: Double? = nil
        var reset: Double? = nil
        if let k = pick, let b = quota[k] as? [String: Any] {
            if let f = num(b["remaining_fraction"]) { pct = f * 100 }
            if let e = num(b["reset_epoch"]) { reset = e }
            else if let s = b["reset_time"] as? String { reset = parseDate(s) }
            else if let r = num(b["reset_time"]) { reset = r > 1e12 ? r / 1000 : r }
            else if let r = num(b["reset_in_seconds"]) { reset = updated + r }
            // 本地服务偶尔给出已经过去的重置时间，这时以剩余比例为准，只是不显示倒计时
            if let r = reset, r < Date().timeIntervalSince1970 { reset = nil }
        }
        return Ring(id: id, label: label, symbol: "sparkle", pct: pct, color: geminiBlue, sub: countdown(reset))
    }

    // Codex（ChatGPT）：格式同 Claude；没有 codex.json 或该窗口不存在（免费账号可能只有一个窗口）就不显示
    private func codexRing(_ key: String, label: String) -> Ring? {
        guard let w = (readJSON("codex.json")?[key]) as? [String: Any], let used = num(w["used_percentage"]) else { return nil }
        let reset = num(w["resets_at"])
        let pct = (reset ?? .infinity) < Date().timeIntervalSince1970 ? 100 : max(0, 100 - used)
        return Ring(id: "x-\(key)", label: label, symbol: codeSymbol,
                    pct: pct, color: codexSilver, sub: countdown(reset))
    }

    // 显示哪几家：~/.agent-widget/config.json 写 {"show": ["mac", "claude", "codex"]} 可以手动指定（按写的顺序）；
    // 没有这个文件就自动：哪家有数据显示哪家，再加上 Mac 电量。一家数据都没有（刚装好）就三家都显示“—”。
    func reload() {
        let (bat, onAC) = battery()
        let mac = Ring(id: "mac", label: "Mac", symbol: onAC ? "bolt.fill" : "laptopcomputer", pct: bat, color: appleGreen, sub: onAC ? "充电中" : "")
        let claude = [claudeRing("five_hour", label: "Claude 5h"), claudeRing("seven_day", label: "Claude 7天")]
        let gemini = [geminiRing(match: ["5h", "five"], label: "Gemini 5h", id: "g-5h"),
                      geminiRing(match: ["week", "7d"], label: "Gemini 周", id: "g-week")]
        let codexReal = [codexRing("five_hour", label: "Codex 5h"), codexRing("weekly", label: "Codex 周")].compactMap { $0 }
        let codex = codexReal.isEmpty
            ? [Ring(id: "x-five_hour", label: "Codex 5h", symbol: codeSymbol, pct: nil, color: codexSilver, sub: ""),
               Ring(id: "x-weekly", label: "Codex 周", symbol: codeSymbol, pct: nil, color: codexSilver, sub: "")]
            : codexReal
        let groups: [String: [Ring]] = ["claude": claude, "gemini": gemini, "codex": codex]
        let has: [String: Bool] = ["claude": claude.contains { $0.pct != nil },
                                   "gemini": gemini.contains { $0.pct != nil },
                                   "codex": !codexReal.isEmpty]
        let all = ["claude", "gemini", "codex"]
        let want = ((readJSON("config.json")?["show"] as? [String]) ?? []).map { $0.lowercased() }
        var order = want.filter { groups[$0] != nil }
        var showMac = want.contains("mac")
        if order.isEmpty && !showMac {
            showMac = true
            order = all.filter { has[$0] == true }
            if order.isEmpty { order = all }
        }
        rings = (showMac ? [mac] : []) + order.flatMap { groups[$0] ?? [] }
    }
}

struct RingView: View {
    let r: Ring
    var tint: Color {
        guard let p = r.pct else { return .clear }
        return p <= 20 ? lowRed : r.color
    }
    var body: some View {
        VStack(spacing: 4) {
            ZStack {
                Circle().stroke(Color.white.opacity(0.13), lineWidth: 6)
                Circle()
                    .trim(from: 0, to: CGFloat((r.pct ?? 0) / 100))
                    .stroke(tint, style: StrokeStyle(lineWidth: 6, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .animation(.easeOut(duration: 0.6), value: r.pct)
                Image(systemName: r.symbol)
                    .font(.system(size: 17, weight: .medium))
                    .foregroundStyle(.white)
            }
            .frame(width: 54, height: 54)
            Text(r.pct.map { "\(Int($0.rounded()))%" } ?? "—")
                .font(.system(size: 16, weight: .semibold, design: .rounded))
                .foregroundStyle(.white)
            Text(r.label)
                .font(.system(size: 10, weight: .medium))
                .foregroundStyle(.white.opacity(0.62))
                .lineLimit(1)
            Text(r.sub)
                .font(.system(size: 9))
                .foregroundStyle(.white.opacity(0.42))
                .lineLimit(1)
                .frame(height: 11)
        }
        .frame(width: 64)
    }
}

struct WidgetView: View {
    @ObservedObject var model: WidgetModel
    var body: some View {
        HStack(spacing: 8) {
            ForEach(model.rings) { r in
                RingView(r: r)
                if r.id == "mac" {
                    Rectangle().fill(Color.white.opacity(0.1)).frame(width: 0.5, height: 70)
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 16)
        .background(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .fill(Color(white: 0.11).opacity(0.94))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .stroke(Color.white.opacity(0.08), lineWidth: 0.5)
        )
        .contextMenu {
            Button("立即刷新") { model.runFetcher(force: true) }
            Button("退出小组件") { NSApp.terminate(nil) }
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    var window: NSWindow!
    var host: NSHostingView<WidgetView>!
    var sub: AnyCancellable?
    var dragMonitor: Any?
    let model = WidgetModel()

    // 圆环数量变了（比如刚登录 Codex）就重新算窗口大小，右上角位置不动
    func fitWindow() {
        host.layoutSubtreeIfNeeded()
        let size = host.fittingSize
        var f = window.frame
        guard abs(f.width - size.width) > 0.5 || abs(f.height - size.height) > 0.5 else { return }
        f.origin.x = f.maxX - size.width
        f.origin.y = f.maxY - size.height
        f.size = size
        window.setFrame(f, display: true)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        host = NSHostingView(rootView: WidgetView(model: model))
        let size = host.fittingSize
        host.frame = NSRect(origin: .zero, size: size)
        window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = host
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = true
        // 贴在桌面层：比桌面图标高一层（不然会被访达的桌面图标盖住，点不到也拖不动），但仍在所有普通窗口之下
        window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow)) + 1)
        window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
        window.isMovableByWindowBackground = true
        if !window.setFrameUsingName("AgentWidget"), let s = NSScreen.main?.visibleFrame {
            window.setFrameOrigin(NSPoint(x: s.maxX - size.width - 24, y: s.maxY - size.height - 24))
        }
        window.setFrameAutosaveName("AgentWidget")
        fitWindow()   // 记住的位置可能来自旧版本（圆环数量不同）
        window.orderFront(nil)
        // 拖动：在小组件上按下左键，就让窗口跟着鼠标走。
        // 不依赖系统的“按住窗口背景就能拖”——界面是 SwiftUI 画的，在部分 macOS 上按下会被 SwiftUI 接走，系统就不拖了。
        // 这里在事件分发给界面之前就接住，小组件不在前台时的第一下点击也能拖。右键菜单不受影响。
        dragMonitor = NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { [weak self] event in
            guard let self = self, let w = self.window, event.window === w else { return event }
            w.performDrag(with: event)
            return nil
        }
        sub = model.$rings.map { $0.count }.removeDuplicates().receive(on: RunLoop.main)
            .sink { [weak self] _ in DispatchQueue.main.async { self?.fitWindow() } }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
