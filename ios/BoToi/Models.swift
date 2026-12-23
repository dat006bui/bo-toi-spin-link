import Foundation

enum IOSAppConfig {
    static let currentVersionCode = 2
    static let currentVersionName = "1.1.0"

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

struct SpinLink: Identifiable, Codable, Equatable {
    var id: String { url }
    let title: String
    let url: String
    let dateLabel: String
    let isToday: Bool
    let source: String
}

struct RemoteFeedResponse: Codable {
    let updatedAt: String?
    let links: [RemoteFeedItem]
}

struct RemoteFeedItem: Codable {
    let title: String
    let url: String
    let date: String?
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
