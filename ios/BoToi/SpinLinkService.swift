import Foundation
import UIKit

@MainActor
final class SpinLinkService: ObservableObject {
    @Published var links: [SpinLink] = []
    @Published var claimedURLs: Set<String> = []
    @Published var isLoading = false
    @Published var errorMessage: String?
    @Published var lastUpdatedText = "Tự động cập nhật liên tục"
    @Published var availableUpdate: AppUpdateInfo?
    @Published var statusToast: String?

    private let claimedKey = "botoi_claimed_urls"
    private let cacheKey = "botoi_cached_links"
    private let lastUpdatedKey = "botoi_last_updated"

    init() {
        loadLocalState()
    }

    func loadLocalState() {
        if let saved = UserDefaults.standard.stringArray(forKey: claimedKey) {
            claimedURLs = Set(saved)
        }
        if let data = UserDefaults.standard.data(forKey: cacheKey),
           let decoded = try? JSONDecoder().decode([SpinLink].self, from: data) {
            links = decoded
        }
        let ts = UserDefaults.standard.double(forKey: lastUpdatedKey)
        if ts > 0 {
            updateTimestampLabel(Date(timeIntervalSince1970: ts), offline: false)
        }
    }

    func refresh() async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }

        var fetched: [SpinLink] = []

        // 1. Try Cloud Feed JSON first if configured
        if IOSAppConfig.isRemoteFeedConfigured,
           let cloudLinks = try? await fetchCloudFeed(),
           !cloudLinks.isEmpty {
            fetched = cloudLinks
        }

        // 2. Fallback to live SimpleGameGuide HTML
        if fetched.isEmpty {
            do {
                fetched = try await fetchSimpleGameGuide()
            } catch {
                if links.isEmpty {
                    errorMessage = "Không thể tải link mới. Kiểm tra mạng và thử lại."
                } else {
                    let ts = UserDefaults.standard.double(forKey: lastUpdatedKey)
                    if ts > 0 {
                        updateTimestampLabel(Date(timeIntervalSince1970: ts), offline: true)
                    }
                }
                return
            }
        }

        if !fetched.isEmpty {
            links = fetched
            if let encoded = try? JSONEncoder().encode(fetched) {
                UserDefaults.standard.set(encoded, forKey: cacheKey)
            }
            let now = Date()
            UserDefaults.standard.set(now.timeIntervalSince1970, forKey: lastUpdatedKey)
            updateTimestampLabel(now, offline: false)
        }
    }

    func openReward(_ item: SpinLink) {
        markClaimed(item.url, claimed: true)

        // Try direct coinmaster:// scheme first so iOS switches straight into Coin Master
        if let directURL = buildDirectSchemeURL(from: item.url),
           UIApplication.shared.canOpenURL(directURL) {
            UIApplication.shared.open(directURL)
            return
        }

        // Fallback: open official rewards.coinmaster.com / OneLink (iOS Universal Links opens Coin Master)
        if let webURL = URL(string: item.url) {
            UIApplication.shared.open(webURL)
        }
    }

    func markClaimed(_ url: String, claimed: Bool) {
        if claimed {
            claimedURLs.insert(url)
        } else {
            claimedURLs.remove(url)
        }
        UserDefaults.standard.set(Array(claimedURLs), forKey: claimedKey)
    }

    func checkForUpdate(silent: Bool) async {
        guard IOSAppConfig.isRemoteUpdateConfigured,
              let url = URL(string: IOSAppConfig.remoteVersionURL) else {
            if !silent {
                showToast("Bạn đang dùng bản v\(IOSAppConfig.currentVersionName) (chưa gắn server cập nhật).")
            }
            return
        }

        do {
            var req = URLRequest(url: url)
            req.cachePolicy = .reloadIgnoringLocalCacheData
            let (data, _) = try await URLSession.shared.data(for: req)
            let info = try JSONDecoder().decode(AppUpdateInfo.self, from: data)
            if info.versionCode > IOSAppConfig.currentVersionCode {
                availableUpdate = info
            } else if !silent {
                showToast("Bạn đang dùng phiên bản mới nhất (v\(IOSAppConfig.currentVersionName)).")
            }
        } catch {
            if !silent {
                showToast("Không thể kiểm tra cập nhật lúc này.")
            }
        }
    }

    private func showToast(_ message: String) {
        statusToast = message
        Task {
            try? await Task.sleep(nanoseconds: 2_800_000_000)
            if statusToast == message {
                statusToast = nil
            }
        }
    }

    private func updateTimestampLabel(_ date: Date, offline: Bool) {
        let fmt = DateFormatter()
        fmt.dateFormat = "HH:mm dd/MM"
        let suffix = offline ? " (ngoại tuyến)" : ""
        lastUpdatedText = "Cập nhật lúc \(fmt.string(from: date))\(suffix)"
    }

    private func buildDirectSchemeURL(from rawURL: String) -> URL? {
        guard let components = URLComponents(string: rawURL) else { return nil }
        let items = components.queryItems ?? []
        if let lt = items.first(where: { $0.name == "lt" })?.value, !lt.isEmpty {
            var target = URLComponents()
            target.scheme = "coinmaster"
            target.host = "linkhub-v2"
            target.queryItems = [URLQueryItem(name: "lt", value: lt)]
            return target.url
        }
        if let campaign = items.first(where: { $0.name == "c" })?.value, !campaign.isEmpty {
            var target = URLComponents()
            target.scheme = "coinmaster"
            target.host = "promotions"
            target.queryItems = [URLQueryItem(name: "c", value: campaign)]
            return target.url
        }
        return nil
    }

    private func fetchCloudFeed() async throws -> [SpinLink] {
        guard let url = URL(string: IOSAppConfig.remoteLinksFeedURL) else { return [] }
        var req = URLRequest(url: url)
        req.cachePolicy = .reloadIgnoringLocalCacheData
        let (data, response) = try await URLSession.shared.data(for: req)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { return [] }
        let decoded = try JSONDecoder().decode(RemoteFeedResponse.self, from: data)
        return decoded.links.map { item in
            let (dateLabel, isToday) = Self.formatDateLabel(item.date ?? "")
            let (classifiedCat, classifiedSpins) = Self.classifyLink(title: item.title, url: item.url)
            let cat = item.category.flatMap { LinkCategory(rawValue: $0.uppercased()) } ?? classifiedCat
            let spins = item.spinCount ?? classifiedSpins
            return SpinLink(
                title: Self.formatRewardTitle(item.title),
                url: item.url,
                dateLabel: dateLabel,
                isToday: isToday,
                source: item.source ?? "Cloud Feed",
                category: cat,
                spinCount: spins
            )
        }
    }

    private func fetchSimpleGameGuide() async throws -> [SpinLink] {
        guard let url = URL(string: IOSAppConfig.directSourceURL) else { return [] }
        var req = URLRequest(url: url)
        req.setValue(
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
            forHTTPHeaderField: "User-Agent"
        )
        let (data, response) = try await URLSession.shared.data(for: req)
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let html = String(data: data, encoding: .utf8) else {
            throw URLError(.badServerResponse)
        }
        return Self.parseSimpleGameGuideHTML(html)
    }

    static func parseSimpleGameGuideHTML(_ html: String, maxDays: Int = 5) -> [SpinLink] {
        let parts = html.components(separatedBy: "<div class=\"reward-box\">")
        guard parts.count > 1 else { return [] }

        var results: [SpinLink] = []
        var seen = Set<String>()
        var dayCount = 0

        let strongRegex = try? NSRegularExpression(pattern: "<strong>([^<]{4,40})</strong>", options: [.caseInsensitive])
        let itemRegex = try? NSRegularExpression(pattern: "data-link=\"(https?://[^\"]+)\"[\\s\\S]*?<span>([^<]+)</span>", options: [.caseInsensitive])

        for i in 1..<parts.count {
            if dayCount >= maxDays { break }
            let prev = parts[i - 1]
            var rawDate = ""
            if let strongRegex {
                let nsPrev = prev as NSString
                let matches = strongRegex.matches(in: prev, range: NSRange(location: 0, length: nsPrev.length))
                if let last = matches.last, last.numberOfRanges > 1 {
                    rawDate = nsPrev.substring(with: last.range(at: 1))
                        .trimmingCharacters(in: CharacterSet(charactersIn: " :"))
                }
            }

            let boxChunk: String
            if let range = parts[i].range(of: "<div class='code-block") ?? parts[i].range(of: "<div class=\"code-block") ?? parts[i].range(of: "<div><strong>") {
                boxChunk = String(parts[i][..<range.lowerBound])
            } else {
                boxChunk = parts[i]
            }

            let (dateLabel, isToday) = formatDateLabel(rawDate)
            var foundInDay = 0

            if let itemRegex {
                let nsBox = boxChunk as NSString
                let matches = itemRegex.matches(in: boxChunk, range: NSRange(location: 0, length: nsBox.length))
                for m in matches where m.numberOfRanges > 2 {
                    let linkURL = nsBox.substring(with: m.range(at: 1)).trimmingCharacters(in: .whitespacesAndNewlines)
                    let rawTitle = nsBox.substring(with: m.range(at: 2)).trimmingCharacters(in: .whitespacesAndNewlines)
                    if !seen.contains(linkURL) {
                        seen.insert(linkURL)
                        let (cat, spins) = classifyLink(title: rawTitle, url: linkURL)
                        results.append(
                            SpinLink(
                                title: formatRewardTitle(rawTitle),
                                url: linkURL,
                                dateLabel: dateLabel,
                                isToday: isToday,
                                source: "SimpleGameGuide",
                                category: cat,
                                spinCount: spins
                            )
                        )
                        foundInDay += 1
                    }
                }
            }

            if foundInDay > 0 { dayCount += 1 }
        }
        return results
    }

    static func classifyLink(title: String, url: String) -> (LinkCategory, Int) {
        let lowerTitle = title.lowercased()
        let lowerURL = url.lowercased()
        var spins = 0
        if let regex = try? NSRegularExpression(pattern: "(\\d+)\\s*spins?", options: [.caseInsensitive]) {
            let ns = title as NSString
            if let m = regex.firstMatch(in: title, range: NSRange(location: 0, length: ns.length)),
               m.numberOfRanges > 1 {
                spins = Int(ns.substring(with: m.range(at: 1))) ?? 0
            }
        }
        if lowerTitle.contains("coin") || lowerTitle.contains("gift") ||
            lowerTitle.contains("random") || lowerTitle.contains("mystery") ||
            lowerTitle.contains("bonus") || lowerTitle.contains("chest") ||
            lowerTitle.contains("card") || lowerURL.contains("pe_email") ||
            lowerURL.contains("pe_help") || lowerURL.contains("pe_rich") {
            return (.randomGift, spins)
        }
        if spins >= 150 {
            return (.hotSpin, spins)
        }
        return (.spin, spins)
    }

    static func formatRewardTitle(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return "Quà Spin miễn phí" }
        return trimmed
            .replacingOccurrences(of: "spins", with: "Spins", options: .caseInsensitive)
            .replacingOccurrences(of: "coins", with: "Coins", options: .caseInsensitive)
            .replacingOccurrences(of: " and ", with: " & ", options: .caseInsensitive)
    }

    static func formatDateLabel(_ raw: String) -> (String, Bool) {
        let cleaned = raw.trimmingCharacters(in: CharacterSet(charactersIn: " :"))
        if cleaned.isEmpty { return ("Gần đây", false) }

        let formats = ["MMMM d, yyyy", "MMMM dd, yyyy", "MMM d, yyyy", "d MMMM yyyy"]
        let parser = DateFormatter()
        parser.locale = Locale(identifier: "en_US_POSIX")

        var parsedDate: Date?
        for f in formats {
            parser.dateFormat = f
            if let d = parser.date(from: cleaned) {
                parsedDate = d
                break
            }
        }
        guard let date = parsedDate else { return (cleaned, false) }

        let display = DateFormatter()
        display.dateFormat = "dd/MM/yyyy"
        let formatted = display.string(from: date)

        let cal = Calendar.current
        if cal.isDateInToday(date) {
            return ("Hôm nay • \(formatted)", true)
        } else if cal.isDateInYesterday(date) {
            return ("Hôm qua • \(formatted)", false)
        }
        return (formatted, false)
    }
}
