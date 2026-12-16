import SwiftUI

/// The web app's tokens (web/app.css :root), so both clients read as one product.
enum T {
    static let bg = Color(hex: 0x0F141B)
    static let panel = Color(hex: 0x141B24)
    static let panel2 = Color(hex: 0x18212C)
    static let bar = Color(hex: 0x111821)
    static let line = Color(hex: 0x243040)
    static let line2 = Color(hex: 0x2C3A4A)
    static let line3 = Color(hex: 0x1A232E)
    static let fg = Color(hex: 0xE3E8EE)
    static let fg2 = Color(hex: 0xC3CCD6)
    static let mut = Color(hex: 0x8E9BAA)
    static let mut2 = Color(hex: 0x6B7887)
    static let blue = Color(hex: 0x7FB7FF)
    static let blue2 = Color(hex: 0x3B5F8C)
    static let gold = Color(hex: 0xF0D27E)
    static let goldLine = Color(hex: 0x8C7A3E)
    static let green = Color(hex: 0x4CC9B0)
    static let green2 = Color(hex: 0x9FE0C9)
    static let greenLine = Color(hex: 0x2F7470)
    static let red = Color(hex: 0xEF7B7B)
    static let red2 = Color(hex: 0xF2A3A3)
    static let redLine = Color(hex: 0x7A3B3B)
    static let orange = Color(hex: 0xE8835B)
    static let track = Color(hex: 0x1C2633)

    /// Heatmap ramp: roles posted in a month, 0 → 65+ (web/app.css .r0–.r8).
    static let ramp: [Color] = [0x18222E, 0x1B3346, 0x1F4658, 0x245B66, 0x2F7470, 0x4A8E75, 0x78A976, 0xB8C27A, 0xF0D27E].map { Color(hex: $0) }
    static func dept(_ key: String) -> Color {
        switch key {
        case "eng": return Color(hex: 0x6EA8FE)
        case "pd": return Color(hex: 0xC792EA)
        case "dat": return green
        case "sup": return Color(hex: 0xE8B04B)
        case "gtm": return red
        default: return Color(hex: 0x5C6B7C)
        }
    }

    static func mono(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: size, weight: weight, design: .monospaced) }
    static func sans(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: size, weight: weight) }
    static let pad: CGFloat = 14
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255, opacity: 1)
    }
}

func bucket(_ n: Int) -> Int {
    switch n {
    case ...0: return 0
    case 1: return 1
    case 2: return 2
    case 3...4: return 3
    case 5...8: return 4
    case 9...16: return 5
    case 17...32: return 6
    case 33...64: return 7
    default: return 8
    }
}

private let MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
/// "2026-12-16" → "Dec 16"
func fmtDay(_ d: String?) -> String {
    guard let d, d.count >= 10, let m = Int(d.dropFirst(5).prefix(2)), (1...12).contains(m) else { return "" }
    return "\(MON[m - 1]) \(d.dropFirst(8).prefix(2))"
}
/// "2026-12" → "J"
func monInitial(_ ym: String) -> String { guard let m = Int(ym.suffix(2)), (1...12).contains(m) else { return "?" }; return String(MON[m - 1].prefix(1)) }
func monLabel(_ ym: String) -> String { guard let m = Int(ym.suffix(2)), (1...12).contains(m) else { return ym }; return "\(MON[m - 1]) \(ym.prefix(4))" }
func num(_ n: Int) -> String { n.formatted(.number.grouping(.automatic)) }
