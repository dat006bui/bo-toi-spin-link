import SwiftUI

enum LinkFilter: String, CaseIterable {
    case all = "Tất cả"
    case unclaimed = "Chưa nhận"
    case hotSpin = "🔥 Nhiều Spin"
    case randomGift = "🎁 Quà ngẫu nhiên"
    case claimed = "Đã nhận"
}

struct ContentView: View {
    @StateObject private var service = SpinLinkService()
    @State private var selectedFilter: LinkFilter = .all

    private let bgPrimary = Color(red: 13/255, green: 17/255, blue: 23/255)
    private let bgSurface = Color(red: 22/255, green: 27/255, blue: 34/255)
    private let bgElevated = Color(red: 31/255, green: 38/255, blue: 49/255)
    private let borderSubtle = Color(red: 43/255, green: 51/255, blue: 64/255)
    private let goldPrimary = Color(red: 245/255, green: 184/255, blue: 46/255)
    private let greenClaimed = Color(red: 46/255, green: 160/255, blue: 67/255)
    private let purpleGift = Color(red: 192/255, green: 132/255, blue: 252/255)

    private var unclaimedCount: Int {
        service.links.filter { !service.claimedURLs.contains($0.url) }.count
    }

    private var claimedCount: Int {
        service.links.filter { service.claimedURLs.contains($0.url) }.count
    }

    private var filteredLinks: [SpinLink] {
        switch selectedFilter {
        case .all:
            return service.links
        case .unclaimed:
            return service.links.filter { !service.claimedURLs.contains($0.url) }
        case .hotSpin:
            return service.links.filter { $0.category == .hotSpin }
        case .randomGift:
            return service.links.filter { $0.category == .randomGift }
        case .claimed:
            return service.links.filter { service.claimedURLs.contains($0.url) }
        }
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            bgPrimary.ignoresSafeArea()

            VStack(spacing: 0) {
                headerView
                statsRow
                randomClaimButton
                filterBar

                if let err = service.errorMessage, service.links.isEmpty {
                    emptyStateView(message: err, showRetry: true)
                } else if filteredLinks.isEmpty && !service.isLoading {
                    emptyStateView(
                        message: selectedFilter == .unclaimed
                            ? "Tuyệt vời! Bạn đã nhận hết toàn bộ link hiện có."
                            : "Chưa có link nào trong mục này.",
                        showRetry: service.links.isEmpty
                    )
                } else {
                    ScrollView {
                        LazyVStack(spacing: 10) {
                            ForEach(filteredLinks) { item in
                                let isClaimed = service.claimedURLs.contains(item.url)
                                linkCard(item: item, isClaimed: isClaimed)
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.top, 6)
                        .padding(.bottom, 24)
                    }
                    .refreshable {
                        await service.refresh()
                    }
                }

                footerBar
            }

            if let toast = service.statusToast {
                Text(toast)
                    .font(.caption)
                    .foregroundColor(.white)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(Color.black.opacity(0.85))
                    .cornerRadius(10)
                    .padding(.bottom, 52)
                    .transition(.opacity)
            }
        }
        .task {
            await service.refresh()
            await service.checkForUpdate(silent: true)
        }
        .alert(item: $service.availableUpdate) { update in
            Alert(
                title: Text("Có bản cập nhật mới v\(update.versionName)"),
                message: Text(update.changelog),
                primaryButton: .default(Text("Tải bản mới")) {
                    if let str = update.downloadURLString, let url = URL(string: str) {
                        UIApplication.shared.open(url)
                    }
                },
                secondaryButton: .cancel(Text("Để sau"))
            )
        }
    }

    private var headerView: some View {
        HStack(spacing: 12) {
            ZStack {
                Circle()
                    .fill(goldPrimary.opacity(0.18))
                    .frame(width: 40, height: 40)
                Image(systemName: "bolt.fill")
                    .foregroundColor(goldPrimary)
                    .font(.system(size: 18, weight: .bold))
            }

            VStack(alignment: .leading, spacing: 2) {
                Text("Bố tới")
                    .font(.system(size: 20, weight: .bold))
                    .foregroundColor(.white)
                Text(service.isLoading ? "Đang cập nhật link mới nhất…" : service.lastUpdatedText)
                    .font(.system(size: 12))
                    .foregroundColor(.gray)
                    .lineLimit(1)
            }

            Spacer()

            Button {
                Task { await service.refresh() }
            } label: {
                Image(systemName: "arrow.clockwise")
                    .foregroundColor(.white)
                    .font(.system(size: 17, weight: .semibold))
                    .frame(width: 38, height: 38)
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 12)
        .padding(.bottom, 10)
    }

    private var statsRow: some View {
        HStack(spacing: 12) {
            statBox(title: "Chưa nhận", value: "\(unclaimedCount)", color: goldPrimary)
            statBox(title: "Đã nhận", value: "\(claimedCount)", color: greenClaimed)
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 10)
    }

    private func statBox(title: String, value: String, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.system(size: 12))
                .foregroundColor(.gray)
            Text(value)
                .font(.system(size: 22, weight: .bold))
                .foregroundColor(color)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(bgSurface)
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(borderSubtle, lineWidth: 1))
        .cornerRadius(14)
    }

    private var randomClaimButton: some View {
        Button {
            let pool = service.links.filter { !service.claimedURLs.contains($0.url) }
            let special = pool.filter { $0.category == .randomGift || $0.category == .hotSpin }
            if let chosen = (special.isEmpty ? pool : special).randomElement() {
                service.openReward(chosen)
            }
        } label: {
            Text("🎲 Nhận quà ngẫu nhiên")
                .font(.system(size: 13, weight: .bold))
                .foregroundColor(.white)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 11)
                .background(bgElevated)
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(goldPrimary, lineWidth: 1))
                .cornerRadius(12)
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 10)
    }

    private var filterBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(LinkFilter.allCases, id: \.self) { mode in
                    let isSelected = selectedFilter == mode
                    Button {
                        selectedFilter = mode
                    } label: {
                        Text(mode.rawValue)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(isSelected ? .black : .white)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 7)
                            .background(isSelected ? goldPrimary : bgElevated)
                            .overlay(
                                RoundedRectangle(cornerRadius: 10)
                                    .stroke(isSelected ? goldPrimary : borderSubtle, lineWidth: 1)
                            )
                            .cornerRadius(10)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 8)
        }
    }

    private func linkCard(item: SpinLink, isClaimed: Bool) -> some View {
        HStack(spacing: 12) {
            ZStack {
                Circle()
                    .fill((isClaimed ? greenClaimed : goldPrimary).opacity(0.18))
                    .frame(width: 44, height: 44)
                Image(systemName: isClaimed ? "checkmark" : "bolt.fill")
                    .foregroundColor(isClaimed ? greenClaimed : goldPrimary)
                    .font(.system(size: 18, weight: .bold))
            }

            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(item.title)
                        .font(.system(size: 15, weight: .bold))
                        .foregroundColor(.white)
                        .lineLimit(1)
                    if !isClaimed {
                        if item.category == .randomGift {
                            badgePill(text: "🎁 QUÀ", color: purpleGift)
                        } else if item.category == .hotSpin && item.spinCount >= 200 {
                            badgePill(text: "🔥 SIÊU SPIN", color: .orange)
                        } else if item.isToday {
                            badgePill(text: "MỚI", color: .orange)
                        }
                    }
                }
                Text(item.dateLabel)
                    .font(.system(size: 12))
                    .foregroundColor(.gray)
            }

            Spacer()

            Button {
                service.openReward(item)
            } label: {
                Text(isClaimed ? "Đã nhận" : "Nhận ngay")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundColor(isClaimed ? greenClaimed : Color.black)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 9)
                    .background(isClaimed ? greenClaimed.opacity(0.18) : goldPrimary)
                    .cornerRadius(10)
            }
        }
        .padding(14)
        .background(bgSurface)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(borderSubtle, lineWidth: 1))
        .cornerRadius(16)
        .opacity(isClaimed ? 0.72 : 1.0)
        .contentShape(Rectangle())
        .onTapGesture {
            service.openReward(item)
        }
        .contextMenu {
            if isClaimed {
                Button("Bỏ đánh dấu đã nhận") {
                    service.markClaimed(item.url, claimed: false)
                }
            } else {
                Button("Đánh dấu đã nhận") {
                    service.markClaimed(item.url, claimed: true)
                }
            }
        }
    }

    private func badgePill(text: String, color: Color) -> some View {
        Text(text)
            .font(.system(size: 10, weight: .bold))
            .foregroundColor(color)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(color.opacity(0.2))
            .cornerRadius(5)
    }

    private func emptyStateView(message: String, showRetry: Bool) -> some View {
        VStack(spacing: 14) {
            Spacer()
            Text(message)
                .font(.system(size: 15))
                .foregroundColor(.gray)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
            if showRetry {
                Button("Thử lại") {
                    Task { await service.refresh() }
                }
                .font(.system(size: 14, weight: .bold))
                .foregroundColor(.black)
                .padding(.horizontal, 20)
                .padding(.vertical, 10)
                .background(goldPrimary)
                .cornerRadius(10)
            }
            Spacer()
        }
    }

    private var footerBar: some View {
        HStack {
            Text("Mẹo: Nhấn giữ thẻ để đổi trạng thái")
                .font(.system(size: 11))
                .foregroundColor(.gray)
                .lineLimit(1)
            Spacer()
            Button("v\(IOSAppConfig.currentVersionName) • Cập nhật") {
                Task { await service.checkForUpdate(silent: false) }
            }
            .font(.system(size: 11, weight: .bold))
            .foregroundColor(goldPrimary)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(bgSurface)
    }
}
