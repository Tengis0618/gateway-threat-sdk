#import <React/RCTBridgeModule.h>;

@interface RCT_EXTERN_MODULE(GatewayPay, NSObject)

RCT_EXTERN_METHOD(configure:(NSString *)environment
                  baseUrl:(NSString *)baseUrl
                  headerPrefix:(nullable NSString *)headerPrefix
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(canMakePayments:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(authorize:(NSDictionary *)options

                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

@end