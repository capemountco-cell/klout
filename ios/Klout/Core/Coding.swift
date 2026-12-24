import Foundation

/// Postgres sends 0–6 fractional digits, which ISO8601DateFormatter does not
/// parse reliably, so the fraction is read separately.
enum PostgresDate {
    private static let formatter = ISO8601DateFormatter()

    static func parse(_ text: String) -> Date? {
        guard let dot = text.firstIndex(of: ".") else { return formatter.date(from: text) }
        let rest = text[text.index(after: dot)...]
        let digits = rest.prefix { $0.isNumber }
        guard let base = formatter.date(from: String(text[..<dot]) + String(rest.dropFirst(digits.count))),
              let fraction = Double("0." + digits) else { return nil }
        return base.addingTimeInterval(fraction)
    }

    static func string(_ date: Date) -> String { formatter.string(from: date) }
}

extension JSONDecoder {
    static let klout: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            guard let date = PostgresDate.parse(text) else {
                throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Bad date \(text)"))
            }
            return date
        }
        return d
    }()
}

extension JSONEncoder {
    static let klout: JSONEncoder = {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .custom { date, encoder in
            var c = encoder.singleValueContainer()
            try c.encode(PostgresDate.string(date))
        }
        return e
    }()
}
