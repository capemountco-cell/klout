import Foundation

enum Format {
    static func count(_ n: Int) -> String {
        n >= 100_000 ? n.formatted(.number.notation(.compactName).precision(.fractionLength(0...1))) : n.formatted()
    }

    private static let noDecimals: Set = ["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]
    private static let threeDecimals: Set = ["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]

    static func digits(_ currency: String) -> Int {
        noDecimals.contains(currency) ? 0 : threeDecimals.contains(currency) ? 3 : 2
    }

    /// `minor` is in the currency's smallest unit: cents for USD, yen for JPY.
    static func money(minor: Double, currency: String, compact: Bool = false) -> String {
        let digits = digits(currency)
        let value = minor / pow(10, Double(digits))
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.currencyCode = currency
        if compact, abs(value) >= 1000 {
            f.minimumFractionDigits = 0
            f.maximumFractionDigits = 0
        } else {
            f.minimumFractionDigits = digits
            f.maximumFractionDigits = digits
        }
        return f.string(from: NSNumber(value: value)) ?? "\(value) \(currency)"
    }

    /// Money beside a graph: no empty decimals, and short enough for a narrow edge.
    static func axis(minor: Double, currency: String) -> String {
        let digits = digits(currency), value = minor / pow(10, Double(digits))
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.currencyCode = currency
        let short = value >= 10_000, shown = short ? value / 1000 : value, round = shown == shown.rounded()
        f.minimumFractionDigits = round || short ? 0 : digits
        f.maximumFractionDigits = round ? 0 : short ? 1 : digits
        if short { f.positiveSuffix = "K" + (f.positiveSuffix ?? "") }
        return f.string(from: NSNumber(value: shown)) ?? "\(value)"
    }

    static func percent(_ ratio: Double) -> String {
        (ratio * 100).formatted(.number.precision(.fractionLength(ratio == 0 ? 0 : 2))) + "%"
    }

    static func change(_ ratio: Double) -> String {
        let p = Int((ratio * 100).rounded())
        return p > 0 ? "+\(p.formatted())%" : p < 0 ? "−\(abs(p).formatted())%" : "0%"
    }

    static func duration(_ seconds: Double) -> String {
        let s = Int(seconds.rounded())
        return s < 60 ? "\(s)s" : s < 3600 ? "\(s / 60)m \(s % 60)s" : "\(s / 3600)h \(s % 3600 / 60)m"
    }
}

enum Host {
    /// "https://www.Example.com/shop" → "example.com"; nil if it isn't a domain.
    static func normalize(_ text: String) -> String? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !t.isEmpty, let url = URL(string: t.contains("://") ? t : "https://\(t)"), var host = url.host else { return nil }
        if host.hasPrefix("www.") { host.removeFirst(4) }
        if host.hasSuffix(".") { host.removeLast() }
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyz0123456789-.")
        let labels = host.split(separator: ".", omittingEmptySubsequences: false)
        guard labels.count >= 2, labels.allSatisfy({ !$0.isEmpty }),
              host.unicodeScalars.allSatisfy(allowed.contains) else { return nil }
        return host
    }
}

enum PageLink {
    /// A tracked path on its own site. Paths come from visitors' browsers, so
    /// anything that would lead to another host is refused.
    static func url(domain: String?, path: String) -> URL? {
        guard let domain, path.hasPrefix("/"), let url = URL(string: "https://\(domain)\(path)"),
              url.host?.lowercased() == domain.lowercased(), url.user == nil, url.port == nil else { return nil }
        return url
    }
}

enum Access {
    /// Private accounts made for a new install; long enough that nobody can guess one.
    static func randomHandle() -> String {
        "d-" + (0..<13).map { _ in String(format: "%02x", Int.random(in: 0...255)) }.joined()
    }
    static func randomPin() -> String { (0..<6).map { _ in String(Int.random(in: 0...9)) }.joined() }
}

enum Snippet {
    static func html(key: String) -> String {
        "<script defer src=\"\(Config.collectorURL)/rv.js\" data-key=\"\(key)\"></script>"
    }

    static func purchase(key: String, currency: String) -> String {
        """
        curl -X POST \(Config.collectorURL)/revenue \\
          -H "content-type: application/json" \\
          -H "x-revenue-secret: YOUR_SECRET" \\
          -d '{"key":"\(key)","orderId":"1001","amountMinor":4900,"currency":"\(currency)"}'
        """
    }
}
