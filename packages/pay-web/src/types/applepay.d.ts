/// <reference types="applepayjs" />
export {};

export type ApplePayCapabilityStatus = 
  | "paymentCredentialsAvailable"
  | "paymentCredentialsUnavailable"
  | "paymentCredentialStatusUnknown"
  | "applePayUnsupported";

export interface ApplePayCapabilities {
  paymentCredentialStatus: ApplePayCapabilityStatus;
}
