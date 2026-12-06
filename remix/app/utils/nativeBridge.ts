export type ThingtimeBridgeMessage = {
  type: string;
  payload?: unknown;
  sentAt?: string;
  id?: string;
};

export type ThingtimeNativeBridge = {
  version: string;
  browserReturnVersion?: string;
  lopuVoiceVersion?: string;
  lopuChatActivityVersion?: string;
  widgetVersion?: string;
  notificationsVersion?: string;
  devicePairingVersion?: string;
  deviceLocationVersion?: string;
  lidarVersion?: string;
  fileAccessVersion?: string;
  fileInventoryStrictCoverage?: boolean;
  fileSymbolicLinksVersion?: string;
  fileResourceLimitsVersion?: string;
  filePhotoAutomationVersion?: string;
  fileUploadPolicyVersion?: string;
  filePhotoContinuationVersion?: string;
  fileDownloadVersion?: string;
  fileUploadVersion?: string;
  fileUploadBatchVersion?: string;
  fileSingleUploadVersion?: string;
  fileFolderBatchVersion?: string;
  fileStagingVersion?: string;
  filePublicationVersion?: string;
  fileTrashVersion?: string;
  fileVersionsVersion?: string;
  fileExportVersion?: string;
  platform: 'ios' | 'macos' | 'android';
  isNativeWebView: true;
  postMessage: (message: ThingtimeBridgeMessage) => void;
  postFileFrame?: (frame: ArrayBuffer) => void;
  receiveMessageFromNative?: (message: ThingtimeBridgeMessage) => void;
  onMessage?: (listener: (message: ThingtimeBridgeMessage) => void) => () => void;
  offMessage?: (listener: (message: ThingtimeBridgeMessage) => void) => void;
};

declare global {
  interface Window {
    thingtimeNativeBridge?: ThingtimeNativeBridge;
    thingtimeAuthenticatorSetup?: { version: string; postMessage: (message: Record<string, string>) => void };
  }
}

export const nativeBridgeMessageEvent = 'thingtime:native-message';
export const nativeBridgeReadyEvent = 'thingtime:native-bridge-ready';

export function getNativeBridge() {
  if (typeof window === 'undefined') {
    return undefined;
  }

  return window.thingtimeNativeBridge;
}

export function isNativeBridgeAvailable() {
  return Boolean(getNativeBridge()?.isNativeWebView);
}

export function postNativeBridgeMessage(message: ThingtimeBridgeMessage) {
  const bridge = getNativeBridge();

  if (!bridge?.isNativeWebView) {
    return false;
  }

  bridge.postMessage({
    ...message,
    sentAt: message.sentAt || new Date().toISOString()
  });

  return true;
}

// The general bridge shipped before the native voice controller. Its presence
// alone must never make the UI claim that an iPhone is recording.
export function supportsNativeLopuVoice(bridge = getNativeBridge()): boolean {
  return Boolean(bridge?.isNativeWebView && /^1\.\d+\.\d+$/.test(bridge.lopuVoiceVersion ?? ''));
}

export function supportsNativeVoiceHistory(bridge = getNativeBridge()): boolean {
  if (!supportsNativeLopuVoice(bridge)) return false;
  const [, minor] = bridge!.lopuVoiceVersion!.split('.').map(Number);
  return minor >= 3;
}
