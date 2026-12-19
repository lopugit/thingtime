import type { ImagePresentation } from '~/components/Media/imagePresentation';
import { useCharacterScope } from '~/components/Characters/CharacterScope';
import { useRouteLoaderData } from 'react-router';
import type { TierAllowances } from '~/api/utils/subscriptions/tierCatalog';
import type { ViewReportingMode } from '~/utils/viewReporting';

export type CurrentUser = {
  id: string;
  ttid: string;
  username: string;
  email: string;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  avatarPresentation?: ImagePresentation;
  bannerPresentation?: ImagePresentation;
	avatarAttachmentId: string | null;
	bannerAttachmentId: string | null;
	avatarLinkedUrl: string | null;
	bannerLinkedUrl: string | null;
  // private: own-account responses only, never the public profile
  birthday: string | null;
  emailVerified: boolean;
  isAdmin: boolean;
	// Beta upload-approval scopes (PR #310): public = post/comment/custom-emoji,
	// private = messages + own profile media; admins always true. canUploadMedia
	// is the any-scope alias. All optional so cached pre-gate payloads type-check.
	publicUploadsEnabled?: boolean;
	privateUploadsEnabled?: boolean;
	canUploadMedia?: boolean;
  createdAt: string;
  accountKind: 'user' | 'service';
  emailVerificationRequiredBy: string | null;
  temporary?: boolean;
  isCharacter?: boolean;
	// Flat aliases are retained for older consumers, but all new UI should read
	// the canonical nested projection so unavailable/reconciling accounting is
	// never mistaken for zero usage or an unlimited allowance.
  storageAllowanceBytes: number | null;
  storageUsedBytes: number | null;
	storageRemainingBytes: number | null;
	storageAccountingReady: boolean;
	storage: {
		usedBytes: number | null;
		allowanceBytes: number | null;
		remainingBytes: number | null;
		overageBytes: number | null;
		status: 'ready' | 'reconciling' | 'unavailable';
		accountingVersion: number | null;
		reconciledAt: string | null;
	};
  activeThemeId: string | null;
  activeFeedAlgorithmId: string | null;
	// Owner-only privacy setting. Missing values from an older server are safe:
	// the settings UI treats them as hidden until the next refresh.
	hideEmailOnProfile?: boolean;
	// Owner-only View reporting privacy (utils/viewReporting). Absent from older
	// servers: treat as 'standard', the server default.
	viewReporting?: ViewReportingMode;
	// Owner-only item-count allowances from the subscription tier and admin
	// overrides (null field = Unlimited). Absent from older servers and from
	// projections without a subscription: treat as Unlimited in the UI — the
	// server still enforces the real value.
	tierAllowances?: TierAllowances | null;
	featureLimits?: import('~/api/utils/subscriptions/featureLimits').FeatureLimitsWire | null;
} | null;

// Reads the authenticated user resolved by the root loader (getCurrentUser).
// Revalidates automatically after login/logout/navigation.
export const useCurrentUser = (): CurrentUser => {
  const character = useCharacterScope();
  const data = useRouteLoaderData('root') as { user?: CurrentUser } | undefined;
  return character === undefined ? data?.user ?? null : character;
};

/** Read the confirmed root-loader identity without a composer override.
 * It may itself be a Character; the workspace binding follows this identity. */
export const useRootUser = (): CurrentUser => {
  const data = useRouteLoaderData('root') as { user?: CurrentUser } | undefined;
  return data?.user ?? null;
};
