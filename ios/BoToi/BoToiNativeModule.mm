#import "BoToiNativeModule.h"
#import <UIKit/UIKit.h>
#import <React/RCTReloadCommand.h>

static NSString *const kOtaVerKey = @"botoi_ios_ota_ver";
static NSString *const kOtaPendingKey = @"botoi_ios_ota_pending";
static NSString *const kClaimedKey = @"botoi_claimed_urls";
static NSString *const kCachedLinksKey = @"botoi_cached_links_json";
static NSString *const kLastUpdatedKey = @"botoi_last_updated_ms";
static NSString *const kNotifKey = @"botoi_notif_enabled";

static NSInteger const kBuiltinOtaVersion = 1;
static NSInteger const kNativeVersionCode = 5;
static NSString *const kNativeVersionName = @"2.0.0";

static NSString *const kFeedURL = @"https://raw.githubusercontent.com/dat006bui/bo-toi-spin-link/main/feed/links.json";
static NSString *const kOtaManifestURL = @"https://raw.githubusercontent.com/dat006bui/bo-toi-spin-link/main/ota/manifest-ios.json";

@implementation BoToiNativeModule

RCT_EXPORT_MODULE(BoToiNative);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

+ (NSURL *)otaBundlePath {
  NSArray<NSURL *> *urls = [[NSFileManager defaultManager] URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask];
  NSURL *dir = [urls.firstObject URLByAppendingPathComponent:@"ota" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:dir withIntermediateDirectories:YES attributes:nil error:nil];
  return [dir URLByAppendingPathComponent:@"main.jsbundle"];
}

+ (nullable NSURL *)activeOtaBundleURL {
  NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
  NSURL *fileURL = [self otaBundlePath];
  NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfItemAtPath:fileURL.path error:nil];
  unsigned long long size = [attrs fileSize];
  if (size < 20000) {
    return nil;
  }
  if ([ud boolForKey:kOtaPendingKey]) {
    [[NSFileManager defaultManager] removeItemAtURL:fileURL error:nil];
    [ud setInteger:kBuiltinOtaVersion forKey:kOtaVerKey];
    [ud setBool:NO forKey:kOtaPendingKey];
    [ud synchronize];
    return nil;
  }
  [ud setBool:YES forKey:kOtaPendingKey];
  [ud synchronize];
  return fileURL;
}

RCT_EXPORT_METHOD(markBootOk) {
  NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
  [ud setBool:NO forKey:kOtaPendingKey];
  [ud synchronize];
}

RCT_EXPORT_METHOD(getAppInfo:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
  NSInteger otaVer = MAX([ud integerForKey:kOtaVerKey], kBuiltinOtaVersion);
  BOOL notif = [ud objectForKey:kNotifKey] == nil ? YES : [ud boolForKey:kNotifKey];
  double lastMs = [ud doubleForKey:kLastUpdatedKey];
  resolve(@{
    @"versionName": kNativeVersionName,
    @"versionCode": @(kNativeVersionCode),
    @"otaVersion": @(otaVer),
    @"notificationsEnabled": @(notif),
    @"lastUpdatedMillis": @(lastMs)
  });
}

- (NSSet<NSString *> *)claimedSet {
  NSArray<NSString *> *arr = [[NSUserDefaults standardUserDefaults] stringArrayForKey:kClaimedKey];
  return [NSSet setWithArray:arr ?: @[]];
}

- (NSArray<NSDictionary *> *)enrichLinks:(NSArray<NSDictionary *> *)rawLinks {
  NSSet<NSString *> *claimed = [self claimedSet];
  NSMutableArray *out = [NSMutableArray arrayWithCapacity:rawLinks.count];
  NSDateFormatter *enFmt = [[NSDateFormatter alloc] init];
  enFmt.locale = [NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
  enFmt.dateFormat = @"MMMM d, yyyy";

  NSDateFormatter *viFmt = [[NSDateFormatter alloc] init];
  viFmt.dateFormat = @"dd/MM/yyyy";
  NSCalendar *cal = [NSCalendar currentCalendar];

  for (NSDictionary *item in rawLinks) {
    NSString *url = [item[@"url"] isKindOfClass:[NSString class]] ? item[@"url"] : @"";
    if (url.length == 0) continue;
    NSString *title = [item[@"title"] isKindOfClass:[NSString class]] ? item[@"title"] : @"Spins miễn phí";
    NSString *rawDate = [item[@"date"] isKindOfClass:[NSString class]] ? item[@"date"] : @"";
    NSString *dateLabel = rawDate.length > 0 ? rawDate : @"Gần đây";
    BOOL isToday = NO;
    NSDate *parsed = [enFmt dateFromString:rawDate];
    if (parsed != nil) {
      NSString *dStr = [viFmt stringFromDate:parsed];
      if ([cal isDateInToday:parsed]) {
        dateLabel = [NSString stringWithFormat:@"Hôm nay • %@", dStr];
        isToday = YES;
      } else if ([cal isDateInYesterday:parsed]) {
        dateLabel = [NSString stringWithFormat:@"Hôm qua • %@", dStr];
      } else {
        dateLabel = dStr;
      }
    }
    NSString *category = [item[@"category"] isKindOfClass:[NSString class]] ? item[@"category"] : @"SPIN";
    NSNumber *spinCount = [item[@"spinCount"] isKindOfClass:[NSNumber class]] ? item[@"spinCount"] : @(0);
    [out addObject:@{
      @"id": url,
      @"title": title,
      @"url": url,
      @"dateLabel": dateLabel,
      @"isToday": @(isToday),
      @"source": item[@"source"] ?: @"Cloud Feed",
      @"category": category,
      @"spinCount": spinCount,
      @"isClaimed": @([claimed containsObject:url])
    }];
  }
  return out;
}

RCT_EXPORT_METHOD(getCachedLinksJson:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *cached = [[NSUserDefaults standardUserDefaults] stringForKey:kCachedLinksKey];
  if (cached.length == 0) {
    resolve(@"[]");
    return;
  }
  NSData *data = [cached dataUsingEncoding:NSUTF8StringEncoding];
  id parsed = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
  if ([parsed isKindOfClass:[NSArray class]]) {
    NSSet<NSString *> *claimed = [self claimedSet];
    NSMutableArray *updated = [NSMutableArray array];
    for (NSDictionary *d in parsed) {
      NSMutableDictionary *m = [d mutableCopy];
      m[@"isClaimed"] = @([claimed containsObject:m[@"url"] ?: @""]);
      [updated addObject:m];
    }
    NSData *outData = [NSJSONSerialization dataWithJSONObject:updated options:0 error:nil];
    resolve([[NSString alloc] initWithData:outData encoding:NSUTF8StringEncoding] ?: @"[]");
  } else {
    resolve(@"[]");
  }
}

RCT_EXPORT_METHOD(fetchLatestLinksJson:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:kFeedURL]];
  req.cachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
  req.timeoutInterval = 15;

  [[[NSURLSession sharedSession] dataTaskWithRequest:req completionHandler:^(NSData *data, NSURLResponse *resp, NSError *error) {
    if (error != nil || data == nil) {
      reject(@"FETCH_ERR", error.localizedDescription ?: @"Không thể tải link mới", error);
      return;
    }
    NSDictionary *root = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    NSArray *rawLinks = [root isKindOfClass:[NSDictionary class]] ? root[@"links"] : nil;
    if (![rawLinks isKindOfClass:[NSArray class]] || rawLinks.count == 0) {
      reject(@"FETCH_ERR", @"Dữ liệu link rỗng", nil);
      return;
    }
    NSArray *enriched = [self enrichLinks:rawLinks];
    NSData *jsonData = [NSJSONSerialization dataWithJSONObject:enriched options:0 error:nil];
    NSString *jsonStr = [[NSString alloc] initWithData:jsonData encoding:NSUTF8StringEncoding] ?: @"[]";
    double nowMs = [[NSDate date] timeIntervalSince1970] * 1000.0;

    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    [ud setObject:jsonStr forKey:kCachedLinksKey];
    [ud setDouble:nowMs forKey:kLastUpdatedKey];
    [ud synchronize];

    resolve(@{
      @"linksJson": jsonStr,
      @"sourceName": @"Cloud Feed",
      @"fromCache": @(NO),
      @"lastUpdatedMillis": @(nowMs)
    });
  }] resume];
}

RCT_EXPORT_METHOD(setClaimed:(NSString *)url claimed:(BOOL)claimed resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSMutableSet *set = [[self claimedSet] mutableCopy];
  if (claimed) [set addObject:url];
  else [set removeObject:url];
  NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
  [ud setObject:set.allObjects forKey:kClaimedKey];
  [ud synchronize];
  resolve(@(YES));
}

RCT_EXPORT_METHOD(setNotificationsEnabled:(BOOL)enabled resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
  [ud setBool:enabled forKey:kNotifKey];
  [ud synchronize];
  resolve(@(enabled));
}

RCT_EXPORT_METHOD(openCoinMasterReward:(NSString *)rawUrl resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    NSURLComponents *comp = [NSURLComponents componentsWithString:rawUrl];
    NSString *campaign = nil;
    NSString *lt = nil;
    for (NSURLQueryItem *qi in comp.queryItems) {
      if ([qi.name isEqualToString:@"c"]) campaign = qi.value;
      if ([qi.name isEqualToString:@"lt"]) lt = qi.value;
    }
    NSURL *directURL = nil;
    if (lt.length > 0) {
      NSURLComponents *c = [[NSURLComponents alloc] init];
      c.scheme = @"coinmaster";
      c.host = @"linkhub-v2";
      c.queryItems = @[[NSURLQueryItem queryItemWithName:@"lt" value:lt]];
      directURL = c.URL;
    } else if (campaign.length > 0) {
      NSURLComponents *c = [[NSURLComponents alloc] init];
      c.scheme = @"coinmaster";
      c.host = @"promotions";
      c.queryItems = @[[NSURLQueryItem queryItemWithName:@"c" value:campaign]];
      directURL = c.URL;
    }
    UIApplication *app = [UIApplication sharedApplication];
    if (directURL != nil && [app canOpenURL:directURL]) {
      [app openURL:directURL options:@{} completionHandler:^(BOOL ok) {
        resolve(ok ? @"OPENED_COIN_MASTER" : @"FAILED");
      }];
      return;
    }
    NSURL *webURL = [NSURL URLWithString:rawUrl];
    if (webURL != nil) {
      [app openURL:webURL options:@{} completionHandler:^(BOOL ok) {
        resolve(ok ? @"OPENED_BROWSER_FALLBACK" : @"FAILED");
      }];
    } else {
      resolve(@"FAILED");
    }
  });
}

RCT_EXPORT_METHOD(openPlayStoreCoinMaster) {
  dispatch_async(dispatch_get_main_queue(), ^{
    NSURL *url = [NSURL URLWithString:@"https://apps.apple.com/app/coin-master/id406889139"];
    if (url) {
      [[UIApplication sharedApplication] openURL:url options:@{} completionHandler:nil];
    }
  });
}

RCT_EXPORT_METHOD(checkOtaUpdate:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:kOtaManifestURL]];
  req.cachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
  req.timeoutInterval = 15;

  [[[NSURLSession sharedSession] dataTaskWithRequest:req completionHandler:^(NSData *data, NSURLResponse *resp, NSError *error) {
    if (error != nil || data == nil) {
      reject(@"OTA_CHECK_ERR", error.localizedDescription ?: @"Lỗi kiểm tra OTA", error);
      return;
    }
    NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    if (![obj isKindOfClass:[NSDictionary class]]) {
      reject(@"OTA_CHECK_ERR", @"Manifest OTA không hợp lệ", nil);
      return;
    }
    NSInteger remoteVer = [obj[@"otaVersion"] integerValue];
    NSInteger minNative = [obj[@"minNativeVersionCode"] integerValue];
    NSString *bundleUrl = [obj[@"bundleUrl"] isKindOfClass:[NSString class]] ? obj[@"bundleUrl"] : @"";
    NSString *changelog = [obj[@"changelog"] isKindOfClass:[NSString class]] ? obj[@"changelog"] : @"Cập nhật mới";
    NSInteger activeVer = MAX([[NSUserDefaults standardUserDefaults] integerForKey:kOtaVerKey], kBuiltinOtaVersion);

    BOOL needsNative = minNative > kNativeVersionCode;
    BOOL hasOta = !needsNative && remoteVer > activeVer && [bundleUrl hasPrefix:@"https://"];
    resolve(@{
      @"hasOtaUpdate": @(hasOta),
      @"needsNativeUpdate": @(needsNative),
      @"activeOtaVersion": @(activeVer),
      @"remoteOtaVersion": @(remoteVer),
      @"changelog": changelog,
      @"bundleUrl": bundleUrl
    });
  }] resume];
}

RCT_EXPORT_METHOD(downloadAndApplyOta:(NSString *)bundleUrl newOtaVersion:(NSInteger)newOtaVersion resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:bundleUrl]];
  req.cachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
  req.timeoutInterval = 45;

  [[[NSURLSession sharedSession] dataTaskWithRequest:req completionHandler:^(NSData *data, NSURLResponse *resp, NSError *error) {
    if (error != nil || data == nil || data.length < 20000) {
      reject(@"OTA_DL_ERR", error.localizedDescription ?: @"File OTA tải về không hợp lệ", error);
      return;
    }
    NSURL *dest = [BoToiNativeModule otaBundlePath];
    NSError *writeErr = nil;
    BOOL ok = [data writeToURL:dest options:NSDataWritingAtomic error:&writeErr];
    if (!ok) {
      reject(@"OTA_DL_ERR", writeErr.localizedDescription ?: @"Không thể lưu file OTA", writeErr);
      return;
    }
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    [ud setInteger:newOtaVersion forKey:kOtaVerKey];
    [ud setBool:NO forKey:kOtaPendingKey];
    [ud synchronize];
    resolve(@(YES));
  }] resume];
}

RCT_EXPORT_METHOD(restartApp) {
  dispatch_async(dispatch_get_main_queue(), ^{
    RCTTriggerReloadCommandListeners(@"BoToi OTA Update");
  });
}

@end
