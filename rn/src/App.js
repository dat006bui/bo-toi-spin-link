import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  NativeModules,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';

const Native = NativeModules.BoToiNative;

const CLOUD_FEED_URL = 'https://raw.githubusercontent.com/dat006bui/bo-toi-spin-link/main/feed/links.json';
const DIRECT_SGG_URL = 'https://simplegameguide.com/coin-master-free-spins/';
const STALE_MS = 15 * 60 * 1000;

const COLORS = {
  bgPrimary: '#0D1117',
  bgSurface: '#161B22',
  bgElevated: '#1F2631',
  border: '#2B3340',
  gold: '#F5B82E',
  goldSoft: 'rgba(245, 184, 46, 0.16)',
  green: '#2EA043',
  greenSoft: 'rgba(46, 160, 67, 0.16)',
  orange: '#FB923C',
  orangeSoft: 'rgba(249, 115, 22, 0.18)',
  purple: '#C084FC',
  purpleSoft: 'rgba(168, 85, 247, 0.18)',
  textPrimary: '#F0F6FC',
  textSecondary: '#8B949E',
  textOnGold: '#141004',
};

const FILTERS = [
  {key: 'ALL', label: 'Tất cả'},
  {key: 'SPIN', label: '⚡ Nhận Spin'},
  {key: 'RANDOM_GIFT', label: '🎁 Quà ngẫu nhiên'},
  {key: 'UNCLAIMED', label: 'Chưa nhận'},
  {key: 'CLAIMED', label: 'Đã nhận'},
];

function formatTimestamp(ms, fromCache, isLiveDirect) {
  if (!ms || ms <= 0) return 'Tự động cập nhật liên tục';
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, '0');
  const t = `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  if (fromCache) return `Cập nhật lúc ${t} (ngoại tuyến)`;
  return `Cập nhật lúc ${t}${isLiveDirect ? ' • Trực tiếp' : ''}`;
}

function decodeHtml(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .trim();
}

function getDedupeKey(url) {
  try {
    const m = String(url).match(/[?&]c=([^&]+)/i);
    if (m) return `c:${decodeURIComponent(m[1]).toLowerCase()}`;
    const lt = String(url).match(/[?&]lt=([^&]+)/i);
    if (lt) return `lt:${lt[1]}`;
  } catch {}
  return String(url || '').trim().toLowerCase();
}

function formatViDateLabel(rawDate) {
  const cleaned = String(rawDate || '').replace(/:$/, '').trim();
  if (!cleaned) return {dateLabel: 'Gần đây', isToday: false};
  const parsed = new Date(cleaned);
  if (Number.isNaN(parsed.getTime())) {
    return {dateLabel: cleaned, isToday: false};
  }
  const pad = n => String(n).padStart(2, '0');
  const dStr = `${pad(parsed.getDate())}/${pad(parsed.getMonth() + 1)}/${parsed.getFullYear()}`;
  const now = new Date();
  const sameDay =
    now.getFullYear() === parsed.getFullYear() &&
    now.getMonth() === parsed.getMonth() &&
    now.getDate() === parsed.getDate();
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const isYest =
    yest.getFullYear() === parsed.getFullYear() &&
    yest.getMonth() === parsed.getMonth() &&
    yest.getDate() === parsed.getDate();
  if (sameDay) return {dateLabel: `Hôm nay • ${dStr}`, isToday: true};
  if (isYest) return {dateLabel: `Hôm qua • ${dStr}`, isToday: false};
  return {dateLabel: dStr, isToday: false};
}

function classifyAndTitle(rawTitle, url) {
  const lowerT = String(rawTitle || '').toLowerCase();
  const lowerU = String(url || '').toLowerCase();
  const spinM = String(rawTitle || '').match(/(\d+)\s*spins?/i);
  const spinCount = spinM ? parseInt(spinM[1], 10) : 0;
  const coinM = String(rawTitle || '').match(/([\d.,]+\s*[mkb]?\s*coins?)/i);

  let category = 'SPIN';
  if (
    lowerT.includes('coin') ||
    lowerT.includes('gift') ||
    lowerT.includes('random') ||
    lowerT.includes('mystery') ||
    lowerT.includes('bonus') ||
    lowerU.includes('pe_email') ||
    lowerU.includes('pe_help') ||
    lowerU.includes('pe_rich')
  ) {
    category = 'RANDOM_GIFT';
  } else if (spinCount >= 150) {
    category = 'HOT_SPIN';
  }

  const parts = [];
  if (spinCount > 0) parts.push(`${spinCount} Spins`);
  if (coinM) parts.push(coinM[1].replace(/coins?/i, 'Xu').trim());
  let title = rawTitle || 'Quà Spin miễn phí';
  if (parts.length > 0) {
    const base = parts.join(' + ');
    title = category === 'RANDOM_GIFT' && !coinM ? `${base} (Quà đặc biệt)` : `${base} miễn phí`;
  }
  return {title, category, spinCount};
}

function parseSggHtmlDirect(html, maxDays = 7) {
  const parts = String(html || '').split('<div class="reward-box">');
  const results = [];
  let dayCount = 0;

  for (let i = 1; i < parts.length && dayCount < maxDays; i++) {
    const prev = parts[i - 1];
    const dateMatches = [...prev.matchAll(/<strong>([^<]{4,40})<\/strong>/gi)];
    const rawDate =
      dateMatches.length > 0
        ? decodeHtml(dateMatches[dateMatches.length - 1][1]).replace(/:$/, '').trim()
        : 'Gần đây';
    const {dateLabel, isToday} = formatViDateLabel(rawDate);

    const boxChunk = parts[i].split(/<div class=['"]code-block|<div><strong>/i)[0];
    const itemRe = /data-link="(https?:\/\/[^"]+)"[\s\S]*?<span>([^<]+)<\/span>/gi;
    let found = 0;
    let m;
    while ((m = itemRe.exec(boxChunk)) !== null) {
      const url = decodeHtml(m[1]);
      const rawTitle = decodeHtml(m[2]);
      const {title, category, spinCount} = classifyAndTitle(rawTitle, url);
      results.push({
        id: url,
        title,
        url,
        dateLabel,
        isToday,
        source: 'SimpleGameGuide',
        category,
        spinCount,
        isClaimed: false,
      });
      found++;
    }
    if (found > 0) dayCount++;
  }
  return results;
}

function getRewardDetails(item) {
  const title = String(item.title || '');
  const lowerTitle = title.toLowerCase();
  const url = String(item.url || '').toLowerCase();
  const spins = Number(item.spinCount || 0) || (Number((title.match(/(\d+)\s*spins?/i) || [])[1]) || 0);
  const coinMatch = title.match(/([\d.,]+\s*[mkb]?\s*(?:coins?|xu))/i);

  const items = [];
  if (spins > 0) items.push(`${spins} lượt quay`);
  if (coinMatch) items.push(coinMatch[1].replace(/coins?/i, 'Xu').trim());
  if (item.category === 'RANDOM_GIFT' || lowerTitle.includes('quà') || lowerTitle.includes('gift')) {
    items.push('Quà thưởng theo cấp làng');
  }
  const contentsText = items.length > 0 ? items.join(' + ') : 'Quà Spin / Xu miễn phí';

  let channel = 'Coin Master';
  if (url.includes('pe_fcb')) channel = 'Facebook';
  else if (url.includes('pe_wats')) channel = 'WhatsApp';
  else if (url.includes('pe_chatb')) channel = 'Messenger';
  else if (url.includes('pe_email')) channel = 'Email quà tặng';
  else if (url.includes('pe_help')) channel = 'Sự kiện / Hỗ trợ';
  else if (url.includes('pe_ins')) channel = 'Instagram';
  else if (url.includes('pe_twi')) channel = 'X (Twitter)';
  else if (url.includes('pe_rich')) channel = 'Sự kiện đặc biệt';

  return `Có: ${contentsText} • ${channel}`;
}

export default function App() {
  const [links, setLinks] = useState([]);
  const [filter, setFilter] = useState('ALL');
  const [refreshing, setRefreshing] = useState(false);
  const [loadingText, setLoadingText] = useState('Đang cập nhật link mới nhất…');
  const [errorMsg, setErrorMsg] = useState(null);
  const [notifEnabled, setNotifEnabled] = useState(true);
  const [appInfo, setAppInfo] = useState({versionName: '2.0.0', otaVersion: 1});
  const [otaBanner, setOtaBanner] = useState(null);
  const [otaApplying, setOtaApplying] = useState(false);
  const [toast, setToast] = useState(null);

  const lastFetchRef = useRef(0);

  const showToast = useCallback(msg => {
    setToast(msg);
    setTimeout(() => {
      setToast(curr => (curr === msg ? null : curr));
    }, 2600);
  }, []);

  const loadLinks = useCallback(async () => {
    setRefreshing(true);
    setErrorMsg(null);
    setLoadingText('Đang cập nhật link mới nhất…');
    try {
      // 1. Fetch native repository (Cloud Feed + preserves local claimed state)
      const res = await Native.fetchLatestLinksJson();
      const baseList = JSON.parse(res.linksJson || '[]');
      const claimedSet = new Set(baseList.filter(x => x.isClaimed).map(x => x.url));

      // 2. Check if Cloud Feed on GitHub is older than 15 minutes -> also fetch directly from SimpleGameGuide
      let finalLinks = baseList;
      let usedDirect = false;
      try {
        const metaResp = await fetch(`${CLOUD_FEED_URL}?t=${Date.now()}`, {
          headers: {'Cache-Control': 'no-cache'},
        });
        const metaJson = metaResp.ok ? await metaResp.json() : null;
        const feedUpdatedMs = metaJson?.updatedAt ? Date.parse(metaJson.updatedAt) : 0;
        const isStale = !feedUpdatedMs || Date.now() - feedUpdatedMs > STALE_MS;

        if (isStale) {
          const sggResp = await fetch(DIRECT_SGG_URL, {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
            },
          });
          if (sggResp.ok) {
            const sggHtml = await sggResp.text();
            const directList = parseSggHtmlDirect(sggHtml, 7);
            if (directList.length > 0) {
              const merged = [];
              const seen = new Set();
              // Direct live links first (newest at top), then any extra Cloud Feed links
              for (const item of [...directList, ...baseList]) {
                const key = getDedupeKey(item.url);
                if (!seen.has(key)) {
                  seen.add(key);
                  merged.push({...item, isClaimed: claimedSet.has(item.url) || Boolean(item.isClaimed)});
                }
              }
              finalLinks = merged;
              usedDirect = true;
            }
          }
        }
      } catch {
        // Keep baseList from native repository silently
      }

      setLinks(finalLinks);
      lastFetchRef.current = Date.now();
      setLoadingText(formatTimestamp(Date.now(), res.fromCache && !usedDirect, usedDirect));
    } catch (e) {
      if (links.length === 0) {
        setErrorMsg('Không thể tải link mới. Kiểm tra mạng và thử lại.');
      } else {
        showToast('Không thể tải link mới lúc này.');
      }
      setLoadingText('Ngoại tuyến');
    } finally {
      setRefreshing(false);
    }
  }, [links.length, showToast]);

  const checkOta = useCallback(
    async (silent = true) => {
      try {
        const res = await Native.checkOtaUpdate();
        if (res.hasOtaUpdate) {
          setOtaBanner(res);
          if (!silent) {
            Alert.alert(
              `Có bản cập nhật nóng OTA #${res.remoteOtaVersion}`,
              res.changelog || 'Cập nhật giao diện & tính năng mới ngay trong app (không cần cài lại APK).',
              [
                {text: 'Để sau', style: 'cancel'},
                {
                  text: 'Cập nhật ngay',
                  onPress: () => applyOta(res),
                },
              ],
            );
          }
        } else if (!silent) {
          showToast(`Bạn đang dùng bản mới nhất v${appInfo.versionName} (OTA #${res.activeOtaVersion}).`);
        }
      } catch {
        if (!silent) {
          showToast('Không thể kiểm tra cập nhật lúc này.');
        }
      }
    },
    [appInfo.versionName, showToast],
  );

  const applyOta = useCallback(
    async ota => {
      if (!ota || otaApplying) return;
      setOtaApplying(true);
      try {
        await Native.downloadAndApplyOta(ota.bundleUrl, ota.remoteOtaVersion);
        Alert.alert(
          'Cập nhật hoàn tất!',
          `Đã tải xong bản cập nhật nóng OTA #${ota.remoteOtaVersion}. Khởi động lại app để áp dụng ngay?`,
          [
            {text: 'Để sau', style: 'cancel'},
            {text: 'Áp dụng ngay', onPress: () => Native.restartApp()},
          ],
        );
        setOtaBanner(null);
      } catch (e) {
        showToast(`Lỗi tải OTA: ${e?.message || 'Thử lại sau'}`);
      } finally {
        setOtaApplying(false);
      }
    },
    [otaApplying, showToast],
  );

  useEffect(() => {
    // Signal crash-guard that the active JS bundle booted cleanly
    Native.markBootOk();

    (async () => {
      try {
        const info = await Native.getAppInfo();
        setAppInfo(info);
        setNotifEnabled(Boolean(info.notificationsEnabled));
        const cachedRaw = await Native.getCachedLinksJson();
        const cached = JSON.parse(cachedRaw || '[]');
        if (cached.length > 0) {
          setLinks(cached);
          setLoadingText(formatTimestamp(info.lastUpdatedMillis, true));
        }
      } catch {}

      await loadLinks();
      await checkOta(true);
    })();
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && Date.now() - lastFetchRef.current > 5 * 60 * 1000) {
        loadLinks();
      }
    });
    return () => sub.remove();
  }, [loadLinks]);

  const handleToggleNotif = useCallback(async () => {
    const next = !notifEnabled;
    await Native.setNotificationsEnabled(next);
    setNotifEnabled(next);
    showToast(next ? 'Đã bật thông báo khi có link spin mới' : 'Đã tắt thông báo link mới');
  }, [notifEnabled, showToast]);

  const handleOpenReward = useCallback(
    async item => {
      const res = await Native.openCoinMasterReward(item.url);
      if (res === 'NOT_INSTALLED') {
        Alert.alert(
          'Chưa cài đặt Coin Master',
          'Máy bạn chưa cài game Coin Master. Bạn có muốn mở Google Play để tải game không?',
          [
            {text: 'Đóng', style: 'cancel'},
            {text: 'Mở Google Play', onPress: () => Native.openPlayStoreCoinMaster()},
          ],
        );
        return;
      }

      if (!item.isClaimed) {
        await Native.setClaimed(item.url, true);
        setLinks(prev => prev.map(x => (x.url === item.url ? {...x, isClaimed: true} : x)));
      }
    },
    [],
  );

  const handleLongPress = useCallback(
    async item => {
      const next = !item.isClaimed;
      await Native.setClaimed(item.url, next);
      setLinks(prev => prev.map(x => (x.url === item.url ? {...x, isClaimed: next} : x)));
      showToast(next ? 'Đã đánh dấu đã nhận' : 'Đã bỏ đánh dấu đã nhận');
    },
    [showToast],
  );

  const unclaimedCount = useMemo(() => links.filter(x => !x.isClaimed).length, [links]);
  const claimedCount = useMemo(() => links.filter(x => x.isClaimed).length, [links]);

  const filteredLinks = useMemo(() => {
    switch (filter) {
      case 'SPIN':
        return links.filter(x => x.category !== 'RANDOM_GIFT');
      case 'RANDOM_GIFT':
        return links.filter(x => x.category === 'RANDOM_GIFT');
      case 'UNCLAIMED':
        return links.filter(x => !x.isClaimed);
      case 'CLAIMED':
        return links.filter(x => x.isClaimed);
      default:
        return links;
    }
  }, [filter, links]);

  const renderCard = ({item}) => {
    const claimed = Boolean(item.isClaimed);
    let badge = null;
    if (!claimed) {
      if (item.category === 'RANDOM_GIFT') {
        badge = {text: '🎁 QUÀ', color: COLORS.purple, bg: COLORS.purpleSoft};
      } else if (item.category === 'HOT_SPIN' && item.spinCount >= 200) {
        badge = {text: '🔥 SIÊU SPIN', color: COLORS.orange, bg: COLORS.orangeSoft};
      } else if (item.isToday) {
        badge = {text: 'MỚI', color: COLORS.orange, bg: COLORS.orangeSoft};
      }
    }

    return (
      <Pressable
        onPress={() => handleOpenReward(item)}
        onLongPress={() => handleLongPress(item)}
        style={[styles.card, claimed && styles.cardClaimed]}>
        <View style={[styles.iconCircle, {backgroundColor: claimed ? COLORS.greenSoft : COLORS.goldSoft}]}>
          <Text style={[styles.iconGlyph, {color: claimed ? COLORS.green : COLORS.gold}]}>
            {claimed ? '✓' : '⚡'}
          </Text>
        </View>

        <View style={styles.cardBody}>
          <View style={styles.titleRow}>
            <Text style={styles.cardTitle} numberOfLines={1}>
              {item.title}
            </Text>
            {badge && (
              <View style={[styles.badge, {backgroundColor: badge.bg}]}>
                <Text style={[styles.badgeText, {color: badge.color}]}>{badge.text}</Text>
              </View>
            )}
          </View>
          <Text style={styles.cardDetail} numberOfLines={2}>
            {getRewardDetails(item)}
          </Text>
          <Text style={styles.cardDate}>{item.dateLabel}</Text>
        </View>

        <Pressable
          onPress={() => handleOpenReward(item)}
          style={[styles.actionBtn, claimed ? styles.actionBtnClaimed : styles.actionBtnActive]}>
          <Text style={[styles.actionBtnText, claimed ? styles.actionTextClaimed : styles.actionTextActive]}>
            {claimed ? 'Đã nhận' : 'Nhận ngay'}
          </Text>
        </Pressable>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bgPrimary} />

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.logoCircle}>
          <Text style={styles.logoGlyph}>⚡</Text>
        </View>
        <View style={styles.headerText}>
          <Text style={styles.appTitle}>Bố tới</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {loadingText}
          </Text>
        </View>
        <Pressable onPress={handleToggleNotif} style={styles.iconBtn}>
          <Text style={{fontSize: 18}}>{notifEnabled ? '🔔' : '🔕'}</Text>
        </Pressable>
        <Pressable onPress={loadLinks} style={styles.iconBtn}>
          <Text style={{fontSize: 18, color: COLORS.textPrimary}}>↻</Text>
        </Pressable>
      </View>

      {/* Hot OTA Update Banner */}
      {otaBanner && (
        <Pressable onPress={() => applyOta(otaBanner)} style={styles.otaBanner}>
          {otaApplying ? (
            <ActivityIndicator size="small" color={COLORS.textOnGold} />
          ) : (
            <Text style={styles.otaBannerText}>
              ⚡ Có bản cập nhật nóng OTA #{otaBanner.remoteOtaVersion} — Chạm để cập nhật ngay!
            </Text>
          )}
        </Pressable>
      )}

      {/* Stats Row */}
      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Chưa nhận</Text>
          <Text style={[styles.statValue, {color: COLORS.gold}]}>{unclaimedCount}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Đã nhận</Text>
          <Text style={[styles.statValue, {color: COLORS.green}]}>{claimedCount}</Text>
        </View>
      </View>

      {/* Filter Chips */}
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {FILTERS.map(f => {
            const active = filter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                style={[styles.chip, active && styles.chipActive]}>
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Main List */}
      {errorMsg && links.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>{errorMsg}</Text>
          <Pressable onPress={loadLinks} style={styles.retryBtn}>
            <Text style={styles.retryText}>Thử lại</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={filteredLinks}
          keyExtractor={item => item.url}
          renderItem={renderCard}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={loadLinks}
              tintColor={COLORS.gold}
              colors={[COLORS.gold]}
              progressBackgroundColor={COLORS.bgElevated}
            />
          }
          ListEmptyComponent={
            !refreshing ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>
                  {filter === 'UNCLAIMED'
                    ? 'Tuyệt vời! Bạn đã nhận hết toàn bộ link hiện có.'
                    : 'Chưa có link nào trong mục này.'}
                </Text>
              </View>
            ) : null
          }
        />
      )}

      {/* Toast */}
      {toast && (
        <View style={styles.toast}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}

      {/* Footer */}
      <View style={styles.footer}>
        <Text style={styles.footerTip} numberOfLines={1}>
          Mẹo: Nhấn giữ thẻ để đổi trạng thái
        </Text>
        <Pressable onPress={() => checkOta(false)}>
          <Text style={styles.footerVersion}>
            v{appInfo.versionName} (OTA #{appInfo.otaVersion}) • Cập nhật
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: COLORS.bgPrimary},
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 10,
  },
  logoCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.goldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoGlyph: {fontSize: 18, color: COLORS.gold},
  headerText: {flex: 1, marginLeft: 12},
  appTitle: {color: COLORS.textPrimary, fontSize: 20, fontWeight: '700'},
  subtitle: {color: COLORS.textSecondary, fontSize: 12, marginTop: 1},
  iconBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  otaBanner: {
    marginHorizontal: 16,
    marginBottom: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
  },
  otaBannerText: {color: COLORS.textOnGold, fontSize: 12, fontWeight: '700'},
  statsRow: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.bgSurface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  statLabel: {color: COLORS.textSecondary, fontSize: 12},
  statValue: {fontSize: 22, fontWeight: '700', marginTop: 2},
  filterRow: {paddingHorizontal: 16, paddingBottom: 10, gap: 8},
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: {backgroundColor: COLORS.gold, borderColor: COLORS.gold},
  chipText: {color: COLORS.textPrimary, fontSize: 12, fontWeight: '600'},
  chipTextActive: {color: COLORS.textOnGold},
  listContent: {paddingHorizontal: 16, paddingTop: 4, paddingBottom: 24},
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgSurface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    marginBottom: 10,
  },
  cardClaimed: {opacity: 0.72},
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconGlyph: {fontSize: 18, fontWeight: '700'},
  cardBody: {flex: 1, marginHorizontal: 12},
  titleRow: {flexDirection: 'row', alignItems: 'center', gap: 6},
  cardTitle: {color: COLORS.textPrimary, fontSize: 15, fontWeight: '700', flexShrink: 1},
  badge: {paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5},
  badgeText: {fontSize: 10, fontWeight: '700'},
  cardDetail: {color: '#C9D1D9', fontSize: 12, marginTop: 3, lineHeight: 16},
  cardDate: {color: COLORS.textSecondary, fontSize: 11, marginTop: 3},
  actionBtn: {paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10},
  actionBtnActive: {backgroundColor: COLORS.gold},
  actionBtnClaimed: {backgroundColor: COLORS.greenSoft},
  actionBtnText: {fontSize: 13, fontWeight: '700'},
  actionTextActive: {color: COLORS.textOnGold},
  actionTextClaimed: {color: COLORS.green},
  emptyBox: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32},
  emptyText: {color: COLORS.textSecondary, fontSize: 15, textAlign: 'center'},
  retryBtn: {
    marginTop: 14,
    backgroundColor: COLORS.gold,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryText: {color: COLORS.textOnGold, fontWeight: '700'},
  toast: {
    position: 'absolute',
    bottom: 48,
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.88)',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  toastText: {color: '#fff', fontSize: 12},
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.bgSurface,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  footerTip: {color: COLORS.textSecondary, fontSize: 11, flex: 1, marginRight: 8},
  footerVersion: {color: COLORS.gold, fontSize: 11, fontWeight: '700'},
});
