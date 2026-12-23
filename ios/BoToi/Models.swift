import Foundation

enum IOSAppConfig {
    static let currentVersionCode = 4
    static let currentVersionName = "1.3.0"

    static let remoteLinksFeedURL =
        "https://raw.githubusercontent.com/dat006bui/bo-toi-spin-link/main/feed/links.json"
    static let remoteVersionURL =
        "https://raw.githubusercontent.com/dat006bui/bo-toi-spin-link/main/feed/version.json"

    static let directSourceURL = "https://simplegameguide.com/coin-master-free-spins/"

    static var isRemoteFeedConfigured: Bool {
        remoteLinksFeedURL.hasPrefix("https://") && !remoteLinksFeedURL.contains("YOUR_GITHUB_USER")
    }

    static var isRemoteUpdateConfigured: Bool {
        remoteVersionURL.hasPrefix("https://") && !remoteVersionURL.contains("YOUR_GITHUB_USER")
    }
}

enum LinkCategory: String, Codable {
    case hotSpin = "HOT_SPIN"
    case randomGift = "RANDOM_GIFT"
    case spin = "SPIN"
}

struct SpinLink: Identifiable, Codable, Equatable {
    var id: String { url }
    let title: String
    let url: String
    let dateLabel: String
    let isToday: Bool
    let source: String
    let category: LinkCategory
    let spinCount: Int
}

struct RemoteFeedResponse: Codable {
    let updatedAt: String?
    let links: [RemoteFeedItem]
}

struct RemoteFeedItem: Codable {
    let title: String
    let url: String
    let date: String?
    let category: String?
    let spinCount: Int?
    let source: String?
}

struct AppUpdateInfo: Codable, Identifiable {
    var id: Int { versionCode }
    let versionCode: Int
    let versionName: String
    let ipaUrl: String?
    let apkUrl: String?
    let changelog: String
    let forceUpdate: Bool?

    var downloadURLString: String? {
        if let ipa = ipaUrl, !ipa.isEmpty { return ipa }
        return apkUrl
    }
}
