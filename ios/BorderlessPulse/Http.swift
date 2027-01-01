import Foundation

/// Sends one request and gives back the answer's bytes and status: replaced in the tests.
typealias Send = @Sendable (URLRequest) async throws -> (Data, Int)

/// Requests to the Borderless server, and what its answers say.
enum Http {
    static let send: Send = { request in
        let (data, resp) = try await URLSession.shared.data(for: request)
        return (data, (resp as? HTTPURLResponse)?.statusCode ?? 0)
    }

    /// A GET, or with a body a POST. The server refuses cross-site writes, so a write names its origin.
    static func request(_ path: String, body: [String: Any]? = nil) -> URLRequest {
        let base = AppStore.base
        var r = URLRequest(url: base.appending(path: path))
        if let body {
            r.httpMethod = "POST"
            r.setValue("application/json", forHTTPHeaderField: "content-type")
            r.setValue("\(base.scheme ?? "https")://\(base.host ?? "")", forHTTPHeaderField: "origin")
            r.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        return r
    }

    /// The server's own words: `error` when it refuses, `message` when it answers (#354).
    static func said(_ data: Data) -> String? {
        guard let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return nil }
        return json["message"] as? String ?? json["error"] as? String
    }

    /// An answer that is not a success, as an error that says why.
    struct Refused: LocalizedError {
        let status: Int, text: String
        init(_ data: Data, _ status: Int) { self.status = status; text = Http.said(data) ?? "Borderless answered \(status)." }
        var errorDescription: String? { text }
    }
    /// The answer's bytes, or `Refused`.
    static func ok(_ answer: (Data, Int)) throws -> Data {
        guard (200..<300).contains(answer.1) else { throw Refused(answer.0, answer.1) }
        return answer.0
    }
}
