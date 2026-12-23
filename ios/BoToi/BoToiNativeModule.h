#import <Foundation/Foundation.h>
#import <React/RCTBridgeModule.h>

@interface BoToiNativeModule : NSObject <RCTBridgeModule>
+ (nullable NSURL *)activeOtaBundleURL;
@end
